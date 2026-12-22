-- Reservas de actividades dirigidas (sala, box, spinning).
-- Normas (Normativa General 2021, art. 21, y ordenanza vigente):
--   reserva con hasta dos días de antelación (el día de la clase y los 2 anteriores), solo con el pack contratado,
--   una actividad reservada al día por persona, hasta 3 plazas por sesión por quien reserva,
--   si no hay plaza, lista de espera; quien no avisa y no va, una semana sin poder reservar.

alter table personas add column if not exists sin_reservas_hasta date;

create table if not exists clases (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  actividad text not null,
  codigo_dv integer,
  monitor text,
  packs text[] not null,                  -- packs que dan derecho a reservarla (box, sala, spinning)
  dia text not null check (dia in ('lunes','martes','miercoles','jueves','viernes','sabado','domingo')),
  hora time not null,
  duracion integer not null default 55,
  aforo integer not null default 20 check (aforo > 0),
  aforo_confirmado boolean not null default false,
  se_vende_suelta boolean not null default true,   -- «no tancat» = false
  activa boolean not null default true,
  nota text,
  created_at timestamptz not null default now()
);
alter table clases enable row level security;
create policy ver on clases for select to authenticated using (true);
create policy personal on clases for all to authenticated using (privado.es_personal(centro_id)) with check (privado.es_personal(centro_id));

create table if not exists sesiones_canceladas (
  clase_id uuid not null references clases(id) on delete cascade,
  fecha date not null,
  motivo text,
  por uuid,
  at timestamptz not null default now(),
  primary key (clase_id, fecha)
);
alter table sesiones_canceladas enable row level security;
create policy ver on sesiones_canceladas for select to authenticated using (true);

create table if not exists reservas (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  clase_id uuid not null references clases(id) on delete cascade,
  fecha date not null,
  persona_id uuid not null references personas(id) on delete cascade,
  reservado_por uuid,
  estado text not null check (estado in ('reservada','espera','cancelada','asistio','falta')),
  aviso_pendiente text check (aviso_pendiente in ('plaza','cancelada')),
  created_at timestamptz not null default now(),
  cancelada_at timestamptz
);
create unique index if not exists reservas_una_por_sesion on reservas (clase_id, fecha, persona_id) where estado <> 'cancelada';
create index if not exists reservas_sesion on reservas (clase_id, fecha);
create index if not exists reservas_persona on reservas (persona_id, fecha);
alter table reservas enable row level security;
create policy ver on reservas for select to authenticated using (privado.es_personal(centro_id) or privado.es_mi_persona(persona_id));

create or replace function privado.inicio_sesion(p_fecha date, p_hora time) returns timestamptz
language sql immutable as $$ select (p_fecha + p_hora) at time zone 'Europe/Madrid' $$;

create or replace function privado.dia_de(p_fecha date) returns text language sql immutable as $$
  select (array['lunes','martes','miercoles','jueves','viernes','sabado','domingo'])[extract(isodow from p_fecha)::int]
$$;

create or replace function privado.hoy() returns date language sql stable as $$
  select (now() at time zone 'Europe/Madrid')::date
$$;

-- Packs que tiene una persona un día concreto (el «todo incluido» da todos)
create or replace function privado.packs_persona(p_persona uuid, p_fecha date) returns text[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select unnest(case when pr.tipo = 'todo_incluido' then array['box','sala','spinning'] else a.packs end) x
      from abonos a join productos pr on pr.id = a.producto_id
     where a.persona_id = p_persona and a.estado <> 'baja'
       and a.fecha_inicio <= p_fecha and coalesce(a.baja_efecto, 'infinity'::date) >= p_fecha) t
$$;

-- Sesiones de unos días con su ocupación (sin nombres)
create or replace function public.sesiones_dias(p_centro uuid, p_desde date, p_hasta date)
returns table (clase_id uuid, fecha date, actividad text, monitor text, packs text[], hora time, duracion int,
               aforo int, aforo_confirmado boolean, se_vende_suelta boolean, reservadas int, en_espera int,
               cancelada boolean, motivo text, empezada boolean)
language sql stable security definer set search_path to 'public' as $$
  select c.id, d::date, c.actividad, c.monitor, c.packs, c.hora, c.duracion, c.aforo, c.aforo_confirmado, c.se_vende_suelta,
         (select count(*) from reservas r where r.clase_id = c.id and r.fecha = d::date and r.estado in ('reservada','asistio','falta'))::int,
         (select count(*) from reservas r where r.clase_id = c.id and r.fecha = d::date and r.estado = 'espera')::int,
         sc.clase_id is not null, sc.motivo, privado.inicio_sesion(d::date, c.hora) <= now()
    from generate_series(p_desde, least(p_hasta, p_desde + 13), interval '1 day') d
    join clases c on c.centro_id = p_centro and c.activa and c.dia = privado.dia_de(d::date)
    left join sesiones_canceladas sc on sc.clase_id = c.id and sc.fecha = d::date
   order by d, c.hora, c.actividad
$$;

-- Personas de mi cuenta y sus packs para unos días (para saber qué puede reservar cada una)
create or replace function public.mis_packs(p_desde date, p_hasta date)
returns table (persona_id uuid, nombre text, fecha date, packs text[], sin_reservas_hasta date)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.nombre, d::date, privado.packs_persona(p.id, d::date), p.sin_reservas_hasta
    from personas p cross join generate_series(p_desde, least(p_hasta, p_desde + 13), interval '1 day') d
   where p.auth_user_id = auth.uid() or p.gestionada_por = auth.uid()
$$;

create or replace function public.reservar_clase(p_clase uuid, p_fecha date, p_personas uuid[])
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c clases; staff boolean; pid uuid; pe personas; res jsonb := '[]'; ocupadas int; ya int; est text; hoy date := privado.hoy();
begin
  select * into c from clases where id = p_clase and activa for update;   -- una reserva a la vez por clase
  if not found then raise exception 'Clase no válida'; end if;
  staff := privado.es_personal(c.centro_id);
  if coalesce(array_length(p_personas, 1), 0) = 0 then raise exception 'Elige al menos una persona'; end if;
  if privado.dia_de(p_fecha) <> c.dia then raise exception 'Esa clase no es ese día'; end if;
  if exists (select 1 from sesiones_canceladas where clase_id = c.id and fecha = p_fecha) then raise exception 'Esta sesión está cancelada'; end if;
  if privado.inicio_sesion(p_fecha, c.hora) <= now() then raise exception 'La clase ya ha empezado'; end if;
  if not staff then
    if p_fecha > hoy + 2 then raise exception 'Se puede reservar como mucho con dos días de antelación'; end if;
    ya := (select count(*) from reservas where clase_id = c.id and fecha = p_fecha and reservado_por = auth.uid() and estado <> 'cancelada');
    if ya + array_length(p_personas, 1) > 3 then raise exception 'Cada persona puede reservar como máximo 3 plazas por sesión'; end if;
  end if;

  foreach pid in array p_personas loop
    begin
      pe := null;
      select * into pe from personas where id = pid and centro_id = c.centro_id;
      if pe.id is null or not (staff or privado.es_mi_persona(pid)) then raise exception 'No autorizado'; end if;
      if not staff then
        if not (privado.packs_persona(pid, p_fecha) && c.packs) then raise exception 'No tiene el pack de esta actividad'; end if;
        if pe.sin_reservas_hasta is not null and pe.sin_reservas_hasta >= p_fecha then
          raise exception 'No se presentó a una clase reservada: podrá volver a reservar a partir del %', to_char(pe.sin_reservas_hasta + 1, 'DD/MM');
        end if;
        if exists (select 1 from reservas where persona_id = pid and fecha = p_fecha and estado in ('reservada','espera','asistio')) then
          raise exception 'Ya tiene una actividad reservada ese día';
        end if;
      end if;
      if exists (select 1 from reservas where persona_id = pid and clase_id = c.id and fecha = p_fecha and estado <> 'cancelada') then
        raise exception 'Ya está apuntado a esta clase';
      end if;
      ocupadas := (select count(*) from reservas where clase_id = c.id and fecha = p_fecha and estado in ('reservada','asistio','falta'));
      est := case when ocupadas < c.aforo then 'reservada' else 'espera' end;
      insert into reservas (centro_id, clase_id, fecha, persona_id, reservado_por, estado)
      values (c.centro_id, c.id, p_fecha, pid, auth.uid(), est);
      res := res || jsonb_build_object('persona_id', pid, 'nombre', pe.nombre, 'estado', est);
    exception when others then
      res := res || jsonb_build_object('persona_id', pid, 'nombre', pe.nombre, 'error', sqlerrm);
    end;
  end loop;
  return res;
end $$;

-- Pasa el primero de la lista de espera a reservado (si la clase aún no ha empezado)
create or replace function privado.subir_espera(p_clase uuid, p_fecha date) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c clases; r uuid;
begin
  select * into c from clases where id = p_clase;
  if privado.inicio_sesion(p_fecha, c.hora) <= now() then return; end if;
  while (select count(*) from reservas where clase_id = p_clase and fecha = p_fecha and estado in ('reservada','asistio','falta')) < c.aforo loop
    r := null;
    select id into r from reservas where clase_id = p_clase and fecha = p_fecha and estado = 'espera' order by created_at limit 1;
    exit when r is null;
    update reservas set estado = 'reservada', aviso_pendiente = 'plaza' where id = r;
  end loop;
end $$;

create or replace function public.cancelar_reserva(p_reserva uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r reservas; c clases; staff boolean;
begin
  select * into r from reservas where id = p_reserva;
  if not found then raise exception 'Reserva no encontrada'; end if;
  staff := privado.es_personal(r.centro_id);
  if not (staff or privado.es_mi_persona(r.persona_id)) then raise exception 'No autorizado'; end if;
  if r.estado not in ('reservada','espera') then raise exception 'Esta reserva ya no se puede anular'; end if;
  select * into c from clases where id = r.clase_id for update;
  if not staff and privado.inicio_sesion(r.fecha, c.hora) <= now() then raise exception 'La clase ya ha empezado'; end if;
  update reservas set estado = 'cancelada', cancelada_at = now(), aviso_pendiente = null where id = r.id;
  if r.estado = 'reservada' then perform privado.subir_espera(r.clase_id, r.fecha); end if;
end $$;

-- Recepción o el monitor: vino / no vino. «No vino» sin avisar = una semana sin reservar.
create or replace function public.marcar_asistencia(p_reserva uuid, p_estado text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r reservas;
begin
  select * into r from reservas where id = p_reserva;
  if not found or not privado.es_personal(r.centro_id) then raise exception 'No autorizado'; end if;
  if p_estado not in ('asistio','falta','reservada') or r.estado not in ('reservada','asistio','falta') then raise exception 'Cambio no válido'; end if;
  update reservas set estado = p_estado where id = r.id;
  if p_estado = 'falta' then
    update personas set sin_reservas_hasta = greatest(coalesce(sin_reservas_hasta, r.fecha), r.fecha + 7) where id = r.persona_id;
  elsif r.estado = 'falta' then
    -- Se corrige una falta: se quita la semana si venía de esta
    update personas set sin_reservas_hasta = null where id = r.persona_id and sin_reservas_hasta = r.fecha + 7;
  end if;
end $$;

create or replace function public.cancelar_sesion(p_clase uuid, p_fecha date, p_motivo text)
returns int language plpgsql security definer set search_path to 'public' as $$
declare c clases; n int;
begin
  select * into c from clases where id = p_clase;
  if not found or not privado.es_personal(c.centro_id) then raise exception 'No autorizado'; end if;
  if privado.dia_de(p_fecha) <> c.dia then raise exception 'Esa clase no es ese día'; end if;
  insert into sesiones_canceladas (clase_id, fecha, motivo, por) values (p_clase, p_fecha, nullif(p_motivo, ''), auth.uid())
    on conflict (clase_id, fecha) do update set motivo = excluded.motivo;
  update reservas set estado = 'cancelada', cancelada_at = now(), aviso_pendiente = 'cancelada'
   where clase_id = p_clase and fecha = p_fecha and estado in ('reservada','espera');
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.reabrir_sesion(p_clase uuid, p_fecha date)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from clases where id = p_clase and privado.es_personal(centro_id)) then raise exception 'No autorizado'; end if;
  delete from sesiones_canceladas where clase_id = p_clase and fecha = p_fecha;
end $$;

revoke all on function public.sesiones_dias(uuid, date, date), public.mis_packs(date, date), public.reservar_clase(uuid, date, uuid[]),
  public.cancelar_reserva(uuid), public.marcar_asistencia(uuid, text), public.cancelar_sesion(uuid, date, text),
  public.reabrir_sesion(uuid, date) from public, anon;
grant execute on function public.sesiones_dias(uuid, date, date), public.mis_packs(date, date), public.reservar_clase(uuid, date, uuid[]),
  public.cancelar_reserva(uuid), public.marcar_asistencia(uuid, text), public.cancelar_sesion(uuid, date, text),
  public.reabrir_sesion(uuid, date) to authenticated;

alter function privado.inicio_sesion(date, time) set search_path to 'public';
alter function privado.dia_de(date) set search_path to 'public';
alter function privado.hoy() set search_path to 'public';

-- Horario de diciembre de 2026 (hoja «Pack Desembre '26»). Aforo provisional 20 y 55 minutos hasta confirmarlos.
insert into clases (centro_id, actividad, codigo_dv, monitor, packs, dia, hora, se_vende_suelta, nota)
select c.id, v.actividad, v.codigo_dv, v.monitor, v.packs::text[], v.dia, v.hora::time, v.se_vende_suelta, v.nota from centros c, (values
  ('HIT+TRX', 6913, 'Kike', '{box}', 'lunes', '07:00', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'lunes', '07:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Spinning', 6968, 'Kike', '{spinning}', 'martes', '07:00', true, null),
  ('HIT+TRX', 6872, 'Kike', '{box}', 'miercoles', '07:00', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'miercoles', '07:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Spinning', 6971, 'Kike', '{spinning}', 'jueves', '07:00', true, null),
  ('HIT+TRX Plus', 6874, 'Kike', '{box}', 'viernes', '07:00', true, null),
  ('Ioga', 6978, 'Fatima', '{sala}', 'lunes', '08:00', true, null),
  ('Ioga', 6888, 'Vane', '{sala}', 'martes', '08:00', true, null),
  ('Ioga', 6979, 'Fatima', '{sala}', 'miercoles', '08:00', true, null),
  ('Ioga', 6961, 'Vane', '{sala}', 'jueves', '08:00', true, null),
  ('Ioga', 6983, 'Vane', '{sala}', 'viernes', '08:00', true, null),
  ('Spinning', 6885, 'Xus', '{spinning}', 'lunes', '09:15', true, null),
  ('TRX-Func', 6912, 'Borja', '{box}', 'martes', '09:15', true, null),
  ('Spinning', 6890, 'Xus', '{spinning}', 'miercoles', '09:15', true, null),
  ('TRX-Func', 6894, 'Borja', '{box}', 'jueves', '09:15', true, null),
  ('Spinning', 6895, 'Borja', '{spinning}', 'viernes', '09:15', true, null),
  ('Pilates', 6883, 'Sonia', '{sala}', 'lunes', '09:30', true, null),
  ('Body-T', 6910, 'Kike', '{sala}', 'martes', '09:30', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'martes', '09:30', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Pilates', 6877, 'Sonia', '{sala}', 'miercoles', '09:30', true, null),
  ('Body-T', 6862, 'Kike', '{sala}', 'jueves', '09:30', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'jueves', '09:30', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Tabata', 6880, 'Ricky', '{sala}', 'viernes', '09:30', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'lunes', '14:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Virtual Spinning', null, null, '{spinning}', 'martes', '14:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Virtual Spinning', null, null, '{spinning}', 'miercoles', '14:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Virtual Spinning', null, null, '{spinning}', 'jueves', '14:00', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Funcional', 6904, 'Xus', '{box}', 'lunes', '14:15', true, null),
  ('Body-Tabata', 7199, 'Borja', '{sala}', 'lunes', '14:15', true, 'nueva'),
  ('CrossF', 6865, 'Kike', '{box}', 'martes', '14:15', true, null),
  ('Funcional', 6901, 'Xus', '{box}', 'miercoles', '14:15', true, null),
  ('Body-Tabata', 7200, 'Borja', '{sala}', 'miercoles', '14:15', true, 'nueva'),
  ('CrossF', 6852, 'Kike', '{box}', 'jueves', '14:15', true, null),
  ('Funcional', 6911, 'Ricky', '{box}', 'viernes', '14:15', true, null),
  ('Pilates', 6881, 'Sonia', '{sala}', 'martes', '15:15', true, null),
  ('Pilates', 6879, 'Sonia', '{sala}', 'jueves', '15:15', true, null),
  ('Tabata', 6967, 'Borja', '{sala}', 'martes', '15:30', true, null),
  ('Tabata', 6970, 'Borja', '{sala}', 'jueves', '15:30', true, null),
  ('Zumba', 6864, 'Carol', '{sala}', 'lunes', '15:30', true, null),
  ('Zumba', 6985, 'Carol', '{sala}', 'miercoles', '15:30', true, null),
  ('Zumba', 6871, 'Carol', '{sala}', 'viernes', '15:30', true, null),
  ('Ioga', 6918, 'Vane', '{sala}', 'lunes', '16:30', true, null),
  ('Ioga', 6899, 'Vane', '{sala}', 'martes', '16:30', true, null),
  ('Ioga', 7053, 'Vane', '{sala}', 'miercoles', '16:30', true, null),
  ('Ioga', 6965, 'Vane', '{sala}', 'jueves', '16:30', true, null),
  ('Ioga', 6984, 'Fatima', '{sala}', 'viernes', '16:30', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'lunes', '17:30', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Hybrid', null, 'Jordi', '{box}', 'martes', '16:45', false, 'Antes Spinning 6969 (Sergio). No tancat: no se vende suelto. Pack box supuesto.'),
  ('Virtual Spinning', null, null, '{spinning}', 'miercoles', '17:30', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Hybrid', null, 'Jordi', '{box}', 'jueves', '16:45', false, 'Antes Spinning 6972 (Sergio). No tancat: no se vende suelto. Pack box supuesto.'),
  ('Virtual Spinning', null, null, '{spinning}', 'viernes', '17:30', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Pilates', 6876, 'Sonia', '{sala}', 'lunes', '17:30', true, null),
  ('Ioga', 6962, 'Vane', '{sala}', 'lunes', '17:30', true, null),
  ('Pilates', 6884, 'Sonia', '{sala}', 'miercoles', '17:30', true, null),
  ('Ioga', 6963, 'Vane', '{sala}', 'miercoles', '17:30', true, null),
  ('Pilates', 7054, 'Fatima', '{sala}', 'viernes', '17:30', true, null),
  ('TRX-Abs', 6973, 'Ricky', '{box}', 'lunes', '17:45', true, null),
  ('CrossF', 6974, 'Kike', '{box}', 'martes', '17:45', true, null),
  ('TRX-Abs', 6906, 'Ricky', '{box}', 'miercoles', '17:45', true, null),
  ('CrossF', 6975, 'Kike', '{box}', 'jueves', '17:45', true, null),
  ('TRX-Abs', 7052, 'Guillem', '{box}', 'viernes', '17:50', true, 'Hora corregida a mano'),
  ('BodyT', 6867, 'Guillem', '{sala}', 'martes', '18:00', true, null),
  ('BodyT', 6907, 'Guillem', '{sala}', 'jueves', '18:00', true, null),
  ('Pilates', 6882, 'Sonia', '{sala}', 'lunes', '18:30', true, null),
  ('Pilates', 6878, 'Sonia', '{sala}', 'miercoles', '18:30', true, null),
  ('Pilates', 6959, 'Fatima', '{sala}', 'viernes', '18:30', true, null),
  ('CrossF', 6897, 'Alberto', '{box}', 'lunes', '18:45', true, null),
  ('Híbrid', 6905, 'Kike', '{box}', 'martes', '18:45', true, null),
  ('CrossF', 6903, 'Alberto', '{box}', 'miercoles', '18:45', true, null),
  ('Híbrid', 6902, 'Kike', '{box}', 'jueves', '18:45', true, null),
  ('Funcional-Tabata', null, 'Guillem', '{box}', 'viernes', '18:45', true, 'Código ilegible en la foto'),
  ('Zumba', 6870, 'Carol', '{sala}', 'martes', '19:00', true, null),
  ('BodyT', 6981, 'Guillem', '{sala}', 'martes', '19:00', true, null),
  ('Zumba', 6869, 'Carol', '{sala}', 'jueves', '19:00', true, 'Código dudoso (6869 era el Spinning de Sergio)'),
  ('BodyT', 6982, 'Guillem', '{sala}', 'jueves', '19:00', true, null),
  ('Spinning', 6886, 'Juanki', '{spinning}', 'lunes', '19:15', true, null),
  ('Spinning', 6889, 'Ricky', '{spinning}', 'martes', '19:15', true, null),
  ('Spinning', 6891, 'Juanki', '{spinning}', 'miercoles', '19:15', true, null),
  ('Spinning', 6893, 'Ricky', '{spinning}', 'jueves', '19:15', true, null),
  ('Core', 7073, 'Guillem', '{sala}', 'lunes', '19:30', true, null),
  ('GAC', 6866, 'Sonia', '{sala}', 'lunes', '19:30', true, null),
  ('Core', 7074, 'Guillem', '{sala}', 'miercoles', '19:30', true, null),
  ('GAC', 6863, 'Sonia', '{sala}', 'miercoles', '19:30', true, null),
  ('Ioga', 6966, 'Fatima', '{sala}', 'viernes', '19:30', true, null),
  ('Calistenia', 6998, 'Alberto', '{box}', 'lunes', '19:45', true, null),
  ('Calistenia', 6908, 'Alberto', '{box}', 'miercoles', '19:45', true, null),
  ('CrossFit', null, 'Alberto', '{box}', 'viernes', '19:45', true, 'Antes Calistenia; código dudoso (¿6888?)'),
  ('HIT+TRX', 7055, 'Guillem', '{box}', 'lunes', '20:05', true, null),
  ('HIIT-TRX', 6909, 'Alberto', '{box}', 'martes', '20:05', true, null),
  ('HIT+TRX', 7056, 'Guillem', '{box}', 'miercoles', '20:05', true, null),
  ('HIIT-TRX', 6861, 'Alberto', '{box}', 'jueves', '20:05', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'martes', '20:15', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Ioga', 6900, 'Carol', '{sala}', 'martes', '20:15', true, null),
  ('Virtual Spinning', null, null, '{spinning}', 'jueves', '20:15', true, 'Pack por confirmar (sale en verde en la hoja)'),
  ('Ioga', 6964, 'Carol', '{sala}', 'jueves', '20:15', true, null),
  ('Spinning', 6887, 'Juanki', '{spinning}', 'lunes', '20:15', true, null),
  ('Pilates', 6875, 'Sonia', '{sala}', 'martes', '20:15', true, null),
  ('Spinning', 6892, 'Juanki', '{spinning}', 'miercoles', '20:15', true, null),
  ('Pilates', 6873, 'Sonia', '{sala}', 'jueves', '20:15', true, null),
  ('BodyT', 6977, 'Ricky', '{sala}', 'lunes', '20:30', true, null),
  ('BodyT', 7072, 'Ricky', '{sala}', 'miercoles', '20:30', true, null),
  ('Spinning', null, null, '{spinning}', 'sabado', '09:00', true, 'Dissabtes esportius'),
  ('Body-T', null, null, '{sala}', 'sabado', '10:15', true, 'Dissabtes esportius'),
  ('Cross-F', null, null, '{box}', 'sabado', '11:15', true, 'Dissabtes esportius')
) v(actividad, codigo_dv, monitor, packs, dia, hora, se_vende_suelta, nota) where c.slug = 'carcaixent';
