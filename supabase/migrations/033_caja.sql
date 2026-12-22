-- 033 Caja de recepción: entradas sueltas, bonos de 10 usos, tarjeta, pulsera, taquillas,
-- plazas sueltas de actividades, todo incluido para abonados, ampliaciones y cierre diario.
-- Todo se cobra con tarjeta (la ordenanza no permite efectivo).

alter table articulos add column if not exists reducible boolean not null default false;   -- entrada reducida: 0,50 € menos
alter table articulos add column if not exists usos smallint;                              -- bonos: 10
alter table articulos add column if not exists caducidad_dias smallint;                    -- bonos: 90
alter table articulos add column if not exists necesita text;                              -- 'persona' | 'abonado' | 'abono_anual' | 'sesion'
alter table articulos add column if not exists nota text;

create table if not exists ventas (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  numero int not null,
  ano smallint not null,
  fecha date not null,
  persona_id uuid references personas(id),
  total numeric(10,2) not null,
  metodo text not null default 'tarjeta' check (metodo = 'tarjeta'),
  cobrado_por uuid,
  created_at timestamptz not null default now(),
  anulada_at timestamptz,
  anulada_por uuid,
  motivo_anulacion text,
  unique (centro_id, ano, numero)
);
create index if not exists ventas_dia on ventas (centro_id, fecha);

create table if not exists venta_lineas (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id) on delete cascade,
  articulo_id uuid references articulos(id),
  concepto text not null,
  cantidad smallint not null default 1 check (cantidad between 1 and 50),
  precio numeric(10,2) not null,
  importe numeric(10,2) not null,
  reducida boolean not null default false,
  ref jsonb
);
create index if not exists venta_lineas_venta on venta_lineas (venta_id);

create table if not exists bonos_usos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  persona_id uuid not null references personas(id),
  articulo_id uuid not null references articulos(id),
  venta_id uuid references ventas(id) on delete cascade,
  nombre text not null,
  usos_total smallint not null,
  usos_restantes smallint not null check (usos_restantes >= 0),
  caduca date not null,
  created_at timestamptz not null default now()
);
create index if not exists bonos_usos_persona on bonos_usos (persona_id);

create table if not exists bonos_usos_log (
  id uuid primary key default gen_random_uuid(),
  bono_id uuid not null references bonos_usos(id) on delete cascade,
  por uuid,
  created_at timestamptz not null default now()
);

create table if not exists cierres_caja (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  fecha date not null,
  total_caja numeric(10,2) not null,
  total_otros numeric(10,2) not null,
  num_ventas int not null,
  total_datafono numeric(10,2),
  nota text,
  cerrado_por uuid,
  created_at timestamptz not null default now(),
  unique (centro_id, fecha)
);

alter table ventas enable row level security;
alter table venta_lineas enable row level security;
alter table bonos_usos enable row level security;
alter table bonos_usos_log enable row level security;
alter table cierres_caja enable row level security;
create policy personal on ventas for select to authenticated using (privado.es_personal(centro_id));
create policy personal on venta_lineas for select to authenticated
  using (exists (select 1 from ventas v where v.id = venta_id and privado.es_personal(v.centro_id)));
create policy personal on bonos_usos for select to authenticated using (privado.es_personal(centro_id) or privado.es_mi_persona(persona_id));
create policy personal on bonos_usos_log for select to authenticated
  using (exists (select 1 from bonos_usos b where b.id = bono_id and (privado.es_personal(b.centro_id) or privado.es_mi_persona(b.persona_id))));
create policy personal on cierres_caja for select to authenticated using (privado.es_personal(centro_id));

-- Artículos de la ordenanza vigente (temporada activa)
insert into articulos (centro_id, temporada_id, codigo, categoria, nombre, precio, reducible, usos, caducidad_dias, necesita, orden, nota)
select t.centro_id, t.id, x.codigo, x.categoria, x.nombre, x.precio, x.reducible, x.usos, x.caducidad_dias, x.necesita, x.orden, x.nota
from temporadas t cross join (values
  ('entrada_m_piscina',   'entrada', 'Entrada matinal · Piscina',                3.71, true,  null::smallint, null::smallint, null, 10, 'Salida antes de las 17:00'),
  ('entrada_m_gimnasio',  'entrada', 'Entrada matinal · Gimnasio',               4.77, true,  null, null, null, 11, 'Salida antes de las 17:00'),
  ('entrada_m_balneario', 'entrada', 'Entrada matinal · Balneario',              5.83, true,  null, null, null, 12, 'Salida antes de las 17:00'),
  ('entrada_m_bal_gim',   'entrada', 'Entrada matinal · Balneario y gimnasio',   6.36, true,  null, null, null, 13, 'Salida antes de las 17:00'),
  ('entrada_d_piscina',   'entrada', 'Entrada todo el día · Piscina',            4.77, true,  null, null, null, 20, null),
  ('entrada_d_gimnasio',  'entrada', 'Entrada todo el día · Gimnasio',           5.83, true,  null, null, null, 21, null),
  ('entrada_d_balneario', 'entrada', 'Entrada todo el día · Balneario',          6.89, true,  null, null, null, 22, null),
  ('entrada_d_bal_gim',   'entrada', 'Entrada todo el día · Balneario y gimnasio', 7.42, true, null, null, null, 23, null),
  ('bono_m_piscina',      'bono', 'Bono 10 matinal · Piscina',                   28.62, false, 10, 90, 'persona', 30, 'Personal. Caduca a los 90 días'),
  ('bono_m_pis_gim',      'bono', 'Bono 10 matinal · Piscina y gimnasio',        38.16, false, 10, 90, 'persona', 31, 'Personal. Caduca a los 90 días'),
  ('bono_m_pis_bal',      'bono', 'Bono 10 matinal · Piscina y balneario',       48.76, false, 10, 90, 'persona', 32, 'Personal. Caduca a los 90 días'),
  ('bono_m_todo',         'bono', 'Bono 10 matinal · Piscina, gimnasio y balneario', 51.94, false, 10, 90, 'persona', 33, 'Personal. Caduca a los 90 días'),
  ('bono_d_piscina',      'bono', 'Bono 10 todo el día · Piscina',               38.16, false, 10, 90, 'persona', 40, 'Personal. Caduca a los 90 días'),
  ('bono_d_pis_gim',      'bono', 'Bono 10 todo el día · Piscina y gimnasio',    48.76, false, 10, 90, 'persona', 41, 'Personal. Caduca a los 90 días'),
  ('bono_d_pis_bal',      'bono', 'Bono 10 todo el día · Piscina y balneario',   59.36, false, 10, 90, 'persona', 42, 'Personal. Caduca a los 90 días'),
  ('bono_d_todo',         'bono', 'Bono 10 todo el día · Piscina, gimnasio y balneario', 62.54, false, 10, 90, 'persona', 43, 'Personal. Caduca a los 90 días'),
  ('actividad_abonado',   'actividad', 'Clase suelta · abonado',                 4.00, false, null, null, 'abonado', 50, 'Solo actividades de pack'),
  ('actividad_no_abonado','actividad', 'Clase suelta · no abonado',              5.50, false, null, null, null, 51, 'Solo actividades de pack'),
  ('tarjeta',             'gestion', 'Tarjeta de acceso',                        10.00, false, null, null, null, 60, null),
  ('pulsera',             'gestion', 'Pulsera electrónica',                      13.00, false, null, null, null, 61, null),
  ('reactivacion',        'gestion', 'Reactivación de tarjeta',                   3.00, false, null, null, null, 62, null),
  ('taquilla_vest_trim',  'taquilla', 'Taquilla de vestuario · trimestre',       15.00, false, null, null, 'persona', 70, null),
  ('taquilla_vest_temp',  'taquilla', 'Taquilla de vestuario · temporada',       30.00, false, null, null, 'persona', 71, null),
  ('taquilla_pas_trim',   'taquilla', 'Taquilla de pasillo · trimestre',         10.00, false, null, null, 'persona', 72, null),
  ('taquilla_pas_temp',   'taquilla', 'Taquilla de pasillo · temporada',         20.00, false, null, null, 'persona', 73, null),
  ('todo_incluido_abonados', 'abono', 'Todo incluido de septiembre o julio (abonados)', 23.32, false, null, null, 'abonado', 80, 'Solo septiembre y julio, para quien ya tiene el mes pagado')
) as x(codigo, categoria, nombre, precio, reducible, usos, caducidad_dias, necesita, orden, nota)
where t.activa
on conflict (temporada_id, codigo) do nothing;

update articulos set necesita = 'abono_anual', orden = 90 + (codigo = 'ampliacion_balneario')::int where categoria = 'ampliacion';

-- ¿Tiene ahora un abono activo?
create or replace function privado.es_abonado(p_persona uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from abonos a where a.persona_id = p_persona and a.estado = 'activo'
                 and a.fin_periodo >= (now() at time zone 'Europe/Madrid')::date);
$$;

-- Cobra una venta. p_lineas: [{articulo, cantidad?, reducida?, abono?, clase?, fecha?}]
create or replace function public.vender(p_centro uuid, p_persona uuid, p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  mes int := extract(month from hoy);
  v ventas; l jsonb; art articulos; cant int; pu numeric; red boolean;
  cl clases; ocupadas int; amp jsonb; per personas; refj jsonb;
begin
  if not privado.es_personal(p_centro) then raise exception 'Solo recepción puede cobrar'; end if;
  if exists (select 1 from cierres_caja where centro_id = p_centro and fecha = hoy) then
    raise exception 'La caja de hoy ya está cerrada'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'No hay nada que cobrar'; end if;
  if p_persona is not null then
    select * into per from personas where id = p_persona and centro_id = p_centro;
    if per.id is null then raise exception 'Persona no válida'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('ventas:' || p_centro::text));
  insert into ventas (centro_id, numero, ano, fecha, persona_id, total, cobrado_por)
  values (p_centro,
          coalesce((select max(numero) from ventas where centro_id = p_centro and ano = extract(year from hoy)), 0) + 1,
          extract(year from hoy), hoy, p_persona, 0, auth.uid())
  returning * into v;

  for l in select * from jsonb_array_elements(p_lineas) loop
    select * into art from articulos a where a.id = (l->>'articulo')::uuid and a.centro_id = p_centro and a.activo;
    if art.id is null then raise exception 'Artículo no válido'; end if;
    cant := coalesce((l->>'cantidad')::int, 1);
    red := coalesce((l->>'reducida')::boolean, false) and art.reducible;
    pu := art.precio - case when red then 0.50 else 0 end;
    refj := null;

    if art.necesita in ('persona', 'abonado', 'abono_anual') and p_persona is null then
      raise exception '«%» necesita elegir a la persona', art.nombre; end if;
    if art.necesita = 'abonado' and not privado.es_abonado(p_persona) then
      raise exception '«%» es solo para abonados y % no tiene un abono activo', art.nombre, per.nombre; end if;
    if art.codigo = 'todo_incluido_abonados' and mes not in (9, 7) then
      raise exception 'El todo incluido para abonados es solo en septiembre y julio'; end if;
    if art.categoria in ('bono', 'taquilla', 'ampliacion', 'abono') and cant <> 1 then
      raise exception '«%» va de uno en uno', art.nombre; end if;

    if art.categoria = 'bono' then
      insert into bonos_usos (centro_id, persona_id, articulo_id, venta_id, nombre, usos_total, usos_restantes, caduca)
      values (p_centro, p_persona, art.id, v.id, art.nombre, art.usos, art.usos, hoy + art.caducidad_dias);
    elsif art.categoria = 'ampliacion' then
      if l->>'abono' is null then raise exception 'Elige el abono anual que se amplía'; end if;
      if not exists (select 1 from abonos where id = (l->>'abono')::uuid and persona_id = p_persona) then
        raise exception 'Ese abono no es de esta persona'; end if;
      amp := public.ampliar_abono_anual((l->>'abono')::uuid, replace(art.codigo, 'ampliacion_', ''));
      pu := (amp->>'precio')::numeric;
      refj := jsonb_build_object('abono', l->>'abono', 'nuevo', amp->>'abono');
    elsif art.categoria = 'actividad' and l->>'clase' is not null then
      -- Plaza en una sesión concreta: hace falta la persona y que quede sitio
      if p_persona is null then raise exception 'Para reservar la clase hay que elegir a la persona'; end if;
      if cant <> 1 then raise exception 'Una clase con reserva va de una en una'; end if;
      select * into cl from clases where id = (l->>'clase')::uuid and centro_id = p_centro and activa;
      if cl.id is null or not cl.se_vende_suelta then raise exception 'Esa clase no se vende suelta'; end if;
      if (l->>'fecha')::date < hoy or (l->>'fecha')::date > hoy + 2 then raise exception 'Solo se vende para hoy y los dos días siguientes'; end if;
      if privado.dia_de((l->>'fecha')::date) <> cl.dia then raise exception 'Esa clase no es ese día'; end if;
      if exists (select 1 from sesiones_canceladas s where s.clase_id = cl.id and s.fecha = (l->>'fecha')::date) then
        raise exception 'Esa sesión está cancelada'; end if;
      select count(*) into ocupadas from reservas r where r.clase_id = cl.id and r.fecha = (l->>'fecha')::date and r.estado in ('reservada', 'asistio');
      if ocupadas >= cl.aforo then raise exception 'La clase de % está completa', cl.actividad; end if;
      if exists (select 1 from reservas r where r.clase_id = cl.id and r.fecha = (l->>'fecha')::date and r.persona_id = p_persona and r.estado in ('reservada', 'asistio', 'espera')) then
        raise exception '% ya tiene esa clase reservada', per.nombre; end if;
      insert into reservas (centro_id, clase_id, fecha, persona_id, reservado_por, estado)
      values (p_centro, cl.id, (l->>'fecha')::date, p_persona, auth.uid(), 'reservada');
      refj := jsonb_build_object('clase', cl.id, 'fecha', l->>'fecha', 'actividad', cl.actividad, 'hora', to_char(cl.hora, 'HH24:MI'));
    end if;

    insert into venta_lineas (venta_id, articulo_id, concepto, cantidad, precio, importe, reducida, ref)
    values (v.id, art.id, art.nombre || case when red then ' (reducida)' else '' end, cant, pu, pu * cant, red, refj);
  end loop;

  update ventas set total = (select coalesce(sum(importe), 0) from venta_lineas where venta_id = v.id) where id = v.id returning * into v;
  return jsonb_build_object('id', v.id, 'numero', v.numero, 'ano', v.ano, 'total', v.total);
end $$;

-- Anula una venta del día (la devolución se hace en el datáfono). Deshace bonos sin usar y reservas.
create or replace function public.anular_venta(p_venta uuid, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v ventas; l venta_lineas;
begin
  select * into v from ventas where id = p_venta for update;
  if v.id is null or not privado.es_personal(v.centro_id) then raise exception 'Venta no válida'; end if;
  if v.anulada_at is not null then raise exception 'Ya estaba anulada'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo'; end if;
  if v.fecha <> (now() at time zone 'Europe/Madrid')::date then raise exception 'Solo se anulan ventas de hoy'; end if;
  if exists (select 1 from cierres_caja where centro_id = v.centro_id and fecha = v.fecha) then raise exception 'La caja de hoy ya está cerrada'; end if;
  if exists (select 1 from venta_lineas where venta_id = v.id and ref ? 'nuevo') then
    raise exception 'Una ampliación no se anula desde la caja: díselo a administración'; end if;
  if exists (select 1 from bonos_usos b where b.venta_id = v.id and b.usos_restantes < b.usos_total) then
    raise exception 'El bono ya se ha usado: no se puede anular'; end if;
  delete from bonos_usos where venta_id = v.id;
  for l in select * from venta_lineas where venta_id = v.id and ref ? 'clase' loop
    update reservas set estado = 'cancelada', cancelada_at = now()
     where clase_id = (l.ref->>'clase')::uuid and fecha = (l.ref->>'fecha')::date and persona_id = v.persona_id and estado = 'reservada';
    perform privado.subir_espera((l.ref->>'clase')::uuid, (l.ref->>'fecha')::date);
  end loop;
  update ventas set anulada_at = now(), anulada_por = auth.uid(), motivo_anulacion = trim(p_motivo) where id = v.id;
end $$;

-- Gasta un uso de un bono
create or replace function public.usar_bono(p_bono uuid)
returns smallint language plpgsql security definer set search_path to 'public' as $$
declare b bonos_usos;
begin
  select * into b from bonos_usos where id = p_bono for update;
  if b.id is null or not privado.es_personal(b.centro_id) then raise exception 'Bono no válido'; end if;
  if b.caduca < (now() at time zone 'Europe/Madrid')::date then raise exception 'El bono caducó el %', to_char(b.caduca, 'DD/MM/YYYY'); end if;
  if b.usos_restantes = 0 then raise exception 'Al bono no le quedan usos'; end if;
  update bonos_usos set usos_restantes = usos_restantes - 1 where id = b.id returning * into b;
  insert into bonos_usos_log (bono_id, por) values (b.id, auth.uid());
  return b.usos_restantes;
end $$;

-- Resumen del día: ventas de caja y otros cobros con tarjeta (altas, renovaciones, cursos, segundos plazos)
create or replace function public.resumen_caja(p_centro uuid, p_fecha date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if not privado.es_personal(p_centro) then raise exception 'Solo recepción'; end if;
  select jsonb_build_object(
    'ventas', (select count(*) from ventas where centro_id = p_centro and fecha = p_fecha and anulada_at is null),
    'anuladas', (select count(*) from ventas where centro_id = p_centro and fecha = p_fecha and anulada_at is not null),
    'total_caja', (select coalesce(sum(total), 0) from ventas where centro_id = p_centro and fecha = p_fecha and anulada_at is null),
    'por_categoria', (select coalesce(jsonb_agg(x order by x->>'categoria'), '[]') from (
        select jsonb_build_object('categoria', a.categoria, 'unidades', sum(l.cantidad), 'importe', sum(l.importe)) x
        from venta_lineas l join ventas v on v.id = l.venta_id left join articulos a on a.id = l.articulo_id
        where v.centro_id = p_centro and v.fecha = p_fecha and v.anulada_at is null group by a.categoria) q),
    'otros', (select coalesce(jsonb_agg(o order by o->>'hora'), '[]') from (
        select jsonb_build_object('concepto', case s.tipo when 'alta' then 'Alta' when 'renovacion' then 'Renovación' else 'Curso' end,
               'persona', p.nombre || ' ' || p.apellido1, 'importe', coalesce(s.importe_inicial, s.precio),
               'hora', to_char(s.revisada_at at time zone 'Europe/Madrid', 'HH24:MI')) o
        from solicitudes s join personas p on p.id = s.persona_id
        where s.centro_id = p_centro and s.estado = 'completada' and s.tipo in ('alta', 'renovacion', 'curso')
          and (s.revisada_at at time zone 'Europe/Madrid')::date = p_fecha and coalesce(s.importe_inicial, s.precio, 0) > 0
        union all
        select jsonb_build_object('concepto', 'Segundo plazo', 'persona', x.persona, 'importe', x.importe,
               'hora', to_char(x.pagado_at at time zone 'Europe/Madrid', 'HH24:MI'))
        from public.segundos_plazos(p_centro) x where (x.pagado_at at time zone 'Europe/Madrid')::date = p_fecha) q),
    'cierre', (select to_jsonb(c) from cierres_caja c where c.centro_id = p_centro and c.fecha = p_fecha)
  ) into r;
  r := r || jsonb_build_object('total_otros', (select coalesce(sum((o->>'importe')::numeric), 0) from jsonb_array_elements(r->'otros') o));
  return r;
end $$;

create or replace function public.cerrar_caja(p_centro uuid, p_datafono numeric, p_nota text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare hoy date := (now() at time zone 'Europe/Madrid')::date; r jsonb; c cierres_caja;
begin
  if not privado.es_personal(p_centro) then raise exception 'Solo recepción'; end if;
  if exists (select 1 from cierres_caja where centro_id = p_centro and fecha = hoy) then raise exception 'La caja de hoy ya está cerrada'; end if;
  r := public.resumen_caja(p_centro, hoy);
  insert into cierres_caja (centro_id, fecha, total_caja, total_otros, num_ventas, total_datafono, nota, cerrado_por)
  values (p_centro, hoy, (r->>'total_caja')::numeric, (r->>'total_otros')::numeric, (r->>'ventas')::int, p_datafono, nullif(trim(p_nota), ''), auth.uid())
  returning * into c;
  return to_jsonb(c);
end $$;

-- Solo un administrador reabre una caja cerrada (por un error)
create or replace function public.reabrir_caja(p_centro uuid, p_fecha date)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not privado.es_admin(p_centro) then raise exception 'Solo un administrador puede reabrir la caja'; end if;
  delete from cierres_caja where centro_id = p_centro and fecha = p_fecha;
end $$;

revoke all on function public.vender(uuid, uuid, jsonb), public.anular_venta(uuid, text), public.usar_bono(uuid),
  public.resumen_caja(uuid, date), public.cerrar_caja(uuid, numeric, text), public.reabrir_caja(uuid, date) from public, anon;
grant execute on function public.vender(uuid, uuid, jsonb), public.anular_venta(uuid, text), public.usar_bono(uuid),
  public.resumen_caja(uuid, date), public.cerrar_caja(uuid, numeric, text), public.reabrir_caja(uuid, date) to authenticated;
revoke all on function privado.es_abonado(uuid) from public, anon;

-- La temporada siguiente copia también los datos nuevos de los artículos
do $$ declare d text; begin
  d := pg_get_functiondef('public.preparar_temporada'::regproc);
  d := replace(d, $x$  insert into articulos (centro_id, temporada_id, codigo, categoria, nombre, precio, activo, orden, origen_id)
    select centro_id, nueva, codigo, categoria, nombre, precio, activo, orden, id from articulos where temporada_id = vieja.id;$x$,
  $x$  insert into articulos (centro_id, temporada_id, codigo, categoria, nombre, precio, activo, orden, origen_id, reducible, usos, caducidad_dias, necesita, nota)
    select centro_id, nueva, codigo, categoria, nombre, precio, activo, orden, id, reducible, usos, caducidad_dias, necesita, nota from articulos where temporada_id = vieja.id;$x$);
  if d not like '%reducible, usos, caducidad_dias%' then raise exception 'preparar_temporada no cambiado'; end if;
  execute d;
end $$;
