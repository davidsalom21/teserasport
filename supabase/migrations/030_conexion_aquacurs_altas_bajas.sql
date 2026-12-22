-- Conexión con AquaCurs, fases 2 y 3.
-- 2) Las inscripciones de la temporada activa pasan solas a AquaCurs (alta, cambio de grupo, segundo grupo, baja).
-- 3) Los avisos de baja de los monitores y los cambios de grupo de coordinación llegan a recepción.
-- Todo apagado hasta que un administrador encienda la conexión (centros.aquacurs_conexion).

alter table centros add column if not exists aquacurs_conexion boolean not null default false,
  add column if not exists aquacurs_avisos_at timestamptz;

-- Cola: personas cuyo estado hay que mandar a AquaCurs
create table if not exists aquacurs_pendientes (
  persona_id uuid primary key references personas(id) on delete cascade,
  centro_id uuid not null references centros(id),
  at timestamptz not null default now(),
  intentos int not null default 0,
  error text
);
alter table aquacurs_pendientes enable row level security;
create policy personal_ver on aquacurs_pendientes for select to authenticated using (privado.es_personal(centro_id));

create or replace function privado.marcar_aquacurs() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare r inscripciones;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if exists (select 1 from grupos g join temporadas t on t.id = g.temporada_id where g.id = r.grupo_id and t.activa)
     or (tg_op = 'UPDATE' and exists (select 1 from grupos g join temporadas t on t.id = g.temporada_id where g.id = old.grupo_id and t.activa)) then
    insert into aquacurs_pendientes (persona_id, centro_id) values (r.persona_id, r.centro_id)
      on conflict (persona_id) do update set at = now(), intentos = 0, error = null;
  end if;
  return null;
end $$;
drop trigger if exists marcar_aquacurs on inscripciones;
create trigger marcar_aquacurs after insert or update or delete on inscripciones
  for each row execute function privado.marcar_aquacurs();

-- Cambios de nombre, fecha de nacimiento o correo de alguien que ya está en AquaCurs
create or replace function privado.marcar_aquacurs_persona() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.codigo_aquacurs is not null and (
       (new.nombre, new.apellido1, new.apellido2, new.fecha_nacimiento, new.email)
       is distinct from (old.nombre, old.apellido1, old.apellido2, old.fecha_nacimiento, old.email)) then
    insert into aquacurs_pendientes (persona_id, centro_id) values (new.id, new.centro_id)
      on conflict (persona_id) do update set at = now(), intentos = 0, error = null;
  end if;
  return null;
end $$;
drop trigger if exists marcar_aquacurs_persona on personas;
create trigger marcar_aquacurs_persona after update on personas
  for each row execute function privado.marcar_aquacurs_persona();

create or replace function privado.dia_aquacurs(d text) returns text language sql immutable as $$
  select case d when 'lunes' then 'dl' when 'martes' then 'dm' when 'miercoles' then 'dx'
                when 'jueves' then 'dj' when 'viernes' then 'dv' when 'sabado' then 'ds' else d end
$$;
create or replace function privado.dia_teserasport(d text) returns text language sql immutable as $$
  select case d when 'dl' then 'lunes' when 'dm' then 'martes' when 'dx' then 'miercoles'
                when 'dj' then 'jueves' when 'dv' then 'viernes' when 'ds' then 'sabado' else d end
$$;

-- Lote para AquaCurs: estado completo de cada persona pendiente (grupos de la temporada activa que ya han empezado
-- o empiezan en 3 días). Grupos vacíos = baja.
create or replace function public.aquacurs_lote(p_centro uuid, p_limite int default 200)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.role() <> 'service_role' then raise exception 'No autorizado'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'ref', p.id, 'codusu', p.codigo_aquacurs,
      'nom', concat_ws(' ', p.nombre, p.apellido1, p.apellido2), 'naixement', p.fecha_nacimiento,
      'email', coalesce(nullif(p.email, ''), nullif(p.resp_email, ''),
                        (select t.email from personas t where t.auth_user_id = p.gestionada_por and t.centro_id = p.centro_id limit 1)),
      'grups', coalesce((select jsonb_agg(jsonb_build_object('codi', g.codigo,
                   'dies', case when i.dias is not null then (select jsonb_agg(privado.dia_aquacurs(d)) from unnest(i.dias) d) end)
                   order by i.fecha_inicio, i.created_at)
                 from inscripciones i join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
                where i.persona_id = p.id and t.activa and i.estado in ('activa', 'baja_solicitada')
                  and i.fecha_inicio <= current_date + 3), '[]'::jsonb),
      -- cursos que aún no han empezado: con grupos vacíos y pendents > 0 no es una baja
      'pendents', (select count(*) from inscripciones i join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
                    where i.persona_id = p.id and t.activa and i.estado = 'activa' and i.fecha_inicio > current_date + 3)))
    from (select p.* from aquacurs_pendientes q join personas p on p.id = q.persona_id
           where q.centro_id = p_centro and q.intentos < 5 order by q.at limit p_limite) p), '[]'::jsonb);
end $$;

-- Respuesta de AquaCurs: guarda el código asignado y quita de la cola lo que ha ido bien
create or replace function public.aquacurs_confirmar(p_centro uuid, p_res jsonb, p_hasta timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r jsonb; ok int := 0; mal int := 0; pid uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'No autorizado'; end if;
  for r in select * from jsonb_array_elements(p_res) loop
    pid := (r->>'ref')::uuid;
    if r->>'error' is not null then
      update aquacurs_pendientes set intentos = intentos + 1, error = r->>'error' where persona_id = pid;
      mal := mal + 1;
      continue;
    end if;
    if r->>'codusu' is not null then
      if exists (select 1 from personas where centro_id = p_centro and codigo_aquacurs = (r->>'codusu')::int and id <> pid) then
        update aquacurs_pendientes set intentos = 5, error = 'El código ' || (r->>'codusu') || ' de AquaCurs ya es de otra persona' where persona_id = pid;
        mal := mal + 1;
        continue;
      end if;
      update personas set codigo_aquacurs = (r->>'codusu')::int where id = pid and codigo_aquacurs is null;
    end if;
    delete from aquacurs_pendientes where persona_id = pid and at <= p_hasta;
    ok := ok + 1;
  end loop;
  return jsonb_build_object('enviados', ok, 'errores', mal);
end $$;

-- Avisos que llegan de AquaCurs
create table if not exists avisos_aquacurs (
  id bigserial primary key,
  centro_id uuid not null references centros(id),
  tipo text not null check (tipo in ('baja', 'baja_duda', 'cambio_grupo')),
  clave text not null,
  codusu int,
  persona_id uuid references personas(id) on delete set null,
  inscripcion_id uuid references inscripciones(id) on delete set null,
  nombre text,
  detalle jsonb not null default '{}',
  created_at timestamptz not null default now(),
  resuelto_at timestamptz,
  resuelto_por uuid,
  resolucion text,
  unique (centro_id, clave)
);
alter table avisos_aquacurs enable row level security;
create policy personal_ver on avisos_aquacurs for select to authenticated using (privado.es_personal(centro_id));

create or replace function public.aplicar_avisos_aquacurs(p_centro uuid, p_datos jsonb, p_hasta timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare b jsonb; c jsonb; pe personas; ins uuid; nuevos int := 0; claves text[] := '{}'; k text; cerrados int;
begin
  if auth.role() <> 'service_role' then raise exception 'No autorizado'; end if;
  for b in select * from jsonb_array_elements(coalesce(p_datos->'baixes', '[]')) loop
    k := 'baja:' || (b->>'codusu') || ':' || coalesce(b->'baixa'->>'at', '');
    claves := claves || k;
    pe := null; ins := null;
    select * into pe from personas where centro_id = p_centro and codigo_aquacurs = (b->>'codusu')::int;
    if pe.id is not null then
      select i.id into ins from inscripciones i join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
       where i.persona_id = pe.id and t.activa and i.estado <> 'baja' order by (g.codigo = b->>'codi') desc, i.fecha_inicio limit 1;
    end if;
    insert into avisos_aquacurs (centro_id, tipo, clave, codusu, persona_id, inscripcion_id, nombre, detalle)
    values (p_centro, case when coalesce((b->'baixa'->>'dubte')::boolean, false) then 'baja_duda' else 'baja' end, k,
            (b->>'codusu')::int, pe.id, ins, b->>'nom',
            jsonb_build_object('codi', b->>'codi', 'per', b->'baixa'->>'per', 'motiu', b->'baixa'->>'motiu', 'at', b->'baixa'->>'at'))
    on conflict (centro_id, clave) do nothing;
    if found then nuevos := nuevos + 1; end if;
  end loop;
  -- El aviso ya no está en AquaCurs (coordinación lo ha descartado o el monitor se ha equivocado)
  update avisos_aquacurs set resuelto_at = now(), resolucion = 'Retirado en AquaCurs'
   where centro_id = p_centro and tipo in ('baja', 'baja_duda') and resuelto_at is null and not (clave = any(claves));
  get diagnostics cerrados = row_count;

  for c in select * from jsonb_array_elements(coalesce(p_datos->'canvis', '[]')) loop
    pe := null; ins := null;
    select * into pe from personas where centro_id = p_centro and codigo_aquacurs = (c->>'codusu')::int;
    if pe.id is not null then
      select i.id into ins from inscripciones i join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
       where i.persona_id = pe.id and t.activa and i.estado <> 'baja' and g.codigo = c->>'de_codi' limit 1;
    end if;
    insert into avisos_aquacurs (centro_id, tipo, clave, codusu, persona_id, inscripcion_id, nombre, detalle)
    values (p_centro, 'cambio_grupo', 'canvi:' || (c->>'id'), (c->>'codusu')::int, pe.id, ins, c->>'nom', c)
    on conflict (centro_id, clave) do nothing;
    if found then nuevos := nuevos + 1; end if;
  end loop;
  update centros set aquacurs_avisos_at = p_hasta where id = p_centro;
  return jsonb_build_object('nuevos', nuevos, 'retirados', cerrados);
end $$;

-- Recepción: cerrar un aviso
create or replace function public.resolver_aviso_aquacurs(p_aviso bigint, p_resolucion text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a avisos_aquacurs;
begin
  select * into a from avisos_aquacurs where id = p_aviso;
  if not found or not privado.es_personal(a.centro_id) then raise exception 'No autorizado'; end if;
  update avisos_aquacurs set resuelto_at = now(), resuelto_por = auth.uid(), resolucion = coalesce(nullif(p_resolucion, ''), 'Revisado')
   where id = p_aviso and resuelto_at is null;
  -- Si no se acepta un cambio de grupo, AquaCurs vuelve a tener el grupo que hay en TeseraSport
  if a.tipo = 'cambio_grupo' and a.persona_id is not null then
    insert into aquacurs_pendientes (persona_id, centro_id) values (a.persona_id, a.centro_id)
      on conflict (persona_id) do update set at = now(), intentos = 0, error = null;
  end if;
end $$;

-- Recepción: pasar a TeseraSport el cambio de grupo que ha hecho coordinación en AquaCurs
create or replace function public.aplicar_cambio_aquacurs(p_aviso bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a avisos_aquacurs; i inscripciones; g grupos; g2 grupos; v_dias text[];
begin
  select * into a from avisos_aquacurs where id = p_aviso;
  if not found or not privado.es_personal(a.centro_id) then raise exception 'No autorizado'; end if;
  if a.tipo <> 'cambio_grupo' or a.resuelto_at is not null then raise exception 'Este aviso ya está cerrado'; end if;
  select * into i from inscripciones where id = a.inscripcion_id;
  if i.id is null then raise exception 'No encuentro la inscripción en TeseraSport: hazlo a mano'; end if;
  select * into g from grupos where id = i.grupo_id;
  select * into g2 from grupos where temporada_id = g.temporada_id and codigo = a.detalle->>'a_codi' and activo;
  if g2.id is null then raise exception 'El grupo % no está en TeseraSport', a.detalle->>'a_codi'; end if;
  if jsonb_typeof(a.detalle->'a_dies') = 'array' then
    select array_agg(privado.dia_teserasport(d)) into v_dias from jsonb_array_elements_text(a.detalle->'a_dies') d;
    if v_dias @> g2.dias then v_dias := null; end if;
  end if;
  if (case when v_dias is not null then 'anual'::temporalidad else g2.temporalidad end) <> coalesce(i.temporalidad, g.temporalidad) then
    raise exception 'El cambio también cambia el tipo de curso (y el precio): hazlo como baja y alta nueva';
  end if;
  if v_dias is not null and not (v_dias[1] = any(g2.dias_sueltos)) then raise exception 'En el grupo % no se puede venir solo ese día', g2.codigo; end if;
  update inscripciones set grupo_id = g2.id, dias = v_dias where id = i.id;
  update avisos_aquacurs set resuelto_at = now(), resuelto_por = auth.uid(),
         resolucion = 'Cambiado en TeseraSport a ' || g2.codigo where id = p_aviso;
end $$;

-- Recepción: abrir la baja del curso a partir del aviso (queda en Solicitudes para confirmar fechas)
create or replace function public.baja_desde_aviso_aquacurs(p_aviso bigint)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare a avisos_aquacurs; i inscripciones; sid uuid;
begin
  select * into a from avisos_aquacurs where id = p_aviso;
  if not found or not privado.es_personal(a.centro_id) then raise exception 'No autorizado'; end if;
  if a.tipo not in ('baja', 'baja_duda') or a.resuelto_at is not null then raise exception 'Este aviso ya está cerrado'; end if;
  select * into i from inscripciones where id = a.inscripcion_id;
  if i.id is null then raise exception 'No encuentro el curso en TeseraSport'; end if;
  insert into solicitudes (persona_id, tipo, inscripcion_id, estado, revisada_por)
  values (i.persona_id, 'baja_curso', i.id, 'en_revision', auth.uid()) returning id into sid;
  update avisos_aquacurs set resuelto_at = now(), resuelto_por = auth.uid(), resolucion = 'Baja abierta en Solicitudes' where id = p_aviso;
  return sid;
end $$;

-- Encender o apagar la conexión (solo administración). Al encender, se manda el estado de todos los alumnos.
create or replace function public.conexion_aquacurs(p_centro uuid, p_activa boolean)
returns int language plpgsql security definer set search_path to 'public' as $$
declare n int := 0;
begin
  if not privado.es_admin(p_centro) then raise exception 'Solo un administrador puede cambiar la conexión'; end if;
  update centros set aquacurs_conexion = p_activa, aquacurs_avisos_at = case when p_activa then coalesce(aquacurs_avisos_at, now()) end
   where id = p_centro;
  if p_activa then
    insert into aquacurs_pendientes (persona_id, centro_id)
      select distinct i.persona_id, i.centro_id from inscripciones i join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
       where i.centro_id = p_centro and t.activa
    on conflict (persona_id) do update set at = now(), intentos = 0, error = null;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- Cada noche: los que empiezan dentro de 3 días entran en la cola (el lote solo manda grupos ya empezados o a punto)
create or replace function privado.aquacurs_proximos_inicios() returns void
language sql security definer set search_path to 'public' as $$
  insert into aquacurs_pendientes (persona_id, centro_id)
    select distinct i.persona_id, i.centro_id from inscripciones i
     where i.fecha_inicio = current_date + 3 and i.estado <> 'baja'
  on conflict (persona_id) do update set at = now(), intentos = 0, error = null;
$$;

revoke all on function public.aquacurs_lote(uuid, int) from public, anon, authenticated;
revoke all on function public.aquacurs_confirmar(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.aplicar_avisos_aquacurs(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.resolver_aviso_aquacurs(bigint, text) from public, anon;
revoke all on function public.aplicar_cambio_aquacurs(bigint) from public, anon;
revoke all on function public.baja_desde_aviso_aquacurs(bigint) from public, anon;
revoke all on function public.conexion_aquacurs(uuid, boolean) from public, anon;
grant execute on function public.resolver_aviso_aquacurs(bigint, text), public.aplicar_cambio_aquacurs(bigint),
  public.baja_desde_aviso_aquacurs(bigint), public.conexion_aquacurs(uuid, boolean) to authenticated;

select cron.schedule('teserasport-aquacurs-inicios', '20 2 * * *', 'select privado.aquacurs_proximos_inicios()');
