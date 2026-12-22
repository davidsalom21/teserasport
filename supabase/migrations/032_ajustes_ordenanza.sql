-- Ajustes de la ordenanza fiscal vigente (art. 6 y consideraciones de los abonos):
--   · Alta en abono mensual a partir del día 16: ese mes se cobra el 50 %.
--   · Abono trimestral empezado: se cobran meses enteros (2/3 o 1/3 del trimestre).
--   · Abono o curso anual: se puede pagar en dos plazos (septiembre y antes del 30 de noviembre).
--   · Septiembre y julio: abono mensual «todo incluido» de 37,10 € (23,32 € para quien ya tiene abono ese mes).
--   · Abonados anuales: ampliación de gimnasio (42,40 €) o balneario (53 €) de febrero a julio.

alter table solicitudes add column if not exists importe_inicial numeric(10,2),
  add column if not exists nota_importe text,
  add column if not exists dos_plazos boolean not null default false;
alter table abonos add column if not exists dos_plazos boolean not null default false,
  add column if not exists segundo_plazo numeric(10,2),
  add column if not exists segundo_plazo_pagado_at timestamptz;
alter table inscripciones add column if not exists dos_plazos boolean not null default false,
  add column if not exists segundo_plazo numeric(10,2),
  add column if not exists segundo_plazo_pagado_at timestamptz;
alter table productos add column if not exists meses smallint[],
  add column if not exists requiere_abono boolean not null default false;
-- Un mismo abono puede existir también solo para septiembre y julio, o solo para abonados
drop index if exists productos_unico;
create unique index productos_unico on productos (temporada_id, tipo, temporalidad, modalidad, usos_libres, num_packs,
  coalesce(meses, '{}'), requiere_abono);

-- Lo que se paga al empezar (el precio del periodo sigue siendo el completo para las renovaciones)
create or replace function privado.importe_inicial(p_precio numeric, p_temp temporalidad, p_inicio date, p_tipo tipo_solicitud,
                                                   p_dos_plazos boolean, p_temporada uuid)
returns table (importe numeric, nota text) language plpgsql stable set search_path to 'public' as $$
declare meses int; tini date; fin date;
begin
  if p_precio is null then return query select null::numeric, null::text; return; end if;
  if p_dos_plazos then
    select t.inicio into tini from temporadas t where t.id = p_temporada;
    if p_temp <> 'anual' then raise exception 'Solo se puede pagar en dos plazos un abono o un curso anual'; end if;
    if p_inicio > make_date(extract(year from tini)::int, 11, 30) then
      raise exception 'El pago en dos plazos solo es posible hasta el 30 de noviembre';
    end if;
    return query select round(p_precio / 2, 2), 'Primer plazo: la otra mitad, antes del 30 de noviembre'; return;
  end if;
  if p_tipo = 'alta' then
    if p_temp = 'mensual' and extract(day from p_inicio) >= 16 then
      return query select round(p_precio * 0.5, 2), 'Alta a partir del día 16: este mes se paga el 50 %'; return;
    end if;
    if p_temp = 'trimestral' then
      fin := fin_periodo('trimestral', p_inicio);
      meses := (extract(year from fin) * 12 + extract(month from fin) - extract(year from p_inicio) * 12 - extract(month from p_inicio))::int + 1;
      if meses < 3 then
        return query select round(p_precio * meses / 3, 2), format('Trimestre ya empezado: se cobran %s de 3 meses', meses); return;
      end if;
    end if;
  end if;
  return query select p_precio, null::text;
end $$;

-- validar_solicitud: meses permitidos, «solo abonados», importe inicial y dos plazos
do $$ declare d text; begin
  d := pg_get_functiondef('privado.validar_solicitud'::regproc);
  d := replace(d, 'declare pr productos%rowtype; pe personas%rowtype; ab abonos%rowtype; n int; cb record; staff boolean;',
                  'declare pr productos%rowtype; pe personas%rowtype; ab abonos%rowtype; n int; cb record; staff boolean; v_inicio date; imp record; g grupos%rowtype;');
  d := replace(d, $x$      new.precio := precio_final(new.producto_id, new.bonificacion_id);$x$,
$x$      new.precio := precio_final(new.producto_id, new.bonificacion_id);
      v_inicio := case when new.tipo = 'cambio' then new.fecha_efecto + 1
                       else greatest(current_date, (select t.inicio from temporadas t where t.id = pr.temporada_id)) end;
      if pr.meses is not null and not (extract(month from v_inicio)::smallint = any (pr.meses)) then
        raise exception '«%» solo se puede contratar en septiembre y julio', pr.nombre;
      end if;
      if pr.requiere_abono and not exists (
           select 1 from abonos a join productos ap on ap.id = a.producto_id
            where a.persona_id = pe.id and a.estado <> 'baja' and a.fecha_inicio <= v_inicio and a.fin_periodo >= v_inicio
              and ap.tipo in ('abono','combinado') and cardinality(ap.usos_libres) > 0) then
        raise exception '«%» es solo para quien ya tiene abono ese mes', pr.nombre;
      end if;
      select * into imp from privado.importe_inicial(new.precio, pr.temporalidad, v_inicio, new.tipo, new.dos_plazos, pr.temporada_id);
      new.importe_inicial := imp.importe; new.nota_importe := imp.nota;$x$);
  d := replace(d, $x$    if tg_op = 'INSERT' then new := privado.validar_curso(new);$x$,
$x$    if tg_op = 'INSERT' then
      new := privado.validar_curso(new);
      select * into g from grupos where id = new.grupo_id;
      select * into imp from privado.importe_inicial(new.precio,
          case when new.dias is not null then 'anual'::temporalidad else g.temporalidad end,
          new.inicio_curso, 'curso', new.dos_plazos, g.temporada_id);
      new.importe_inicial := imp.importe; new.nota_importe := imp.nota;$x$);
  d := replace(d, $x$    elsif not staff then new.grupo_id := old.grupo_id; new.precio := old.precio; new.tarifa := old.tarifa; new.inicio_curso := old.inicio_curso;$x$,
                  $x$    elsif not staff then new.grupo_id := old.grupo_id; new.precio := old.precio; new.tarifa := old.tarifa; new.inicio_curso := old.inicio_curso;
      new.importe_inicial := old.importe_inicial; new.nota_importe := old.nota_importe; new.dos_plazos := old.dos_plazos;$x$);
  d := replace(d, $x$    elsif new.tipo = 'baja' then
      new.precio := null;$x$, $x$    elsif new.tipo = 'baja' then
      new.precio := null; new.importe_inicial := null; new.nota_importe := null;$x$);
  if d not like '%privado.importe_inicial(new.precio, pr.temporalidad%' or d not like '%new.inicio_curso, ''curso'', new.dos_plazos%'
     or d not like '%new.dos_plazos := old.dos_plazos%' then
    raise exception 'validar_solicitud no cambiado';
  end if;
  execute d;
end $$;

-- crear_abono: guarda los dos plazos en el abono o la inscripción
do $$ declare d text; begin
  d := pg_get_functiondef('privado.crear_abono'::regproc);
  d := replace(d, $x$insert into inscripciones (centro_id, persona_id, grupo_id, solicitud_id, tarifa, precio, fecha_inicio, fin_periodo, dias, temporalidad)$x$,
                  $x$insert into inscripciones (centro_id, persona_id, grupo_id, solicitud_id, tarifa, precio, fecha_inicio, fin_periodo, dias, temporalidad, dos_plazos, segundo_plazo)$x$);
  d := replace(d, $x$            new.dias, case when new.dias is not null then 'anual'::temporalidad else g.temporalidad end);$x$,
                  $x$            new.dias, case when new.dias is not null then 'anual'::temporalidad else g.temporalidad end,
            new.dos_plazos, case when new.dos_plazos then new.precio - new.importe_inicial end);$x$);
  d := replace(d, $x$                        fecha_inicio, fin_periodo, origen)
    values (new.centro_id, new.persona_id, pr.temporada_id, new.id, new.producto_id, new.packs, new.bonificacion_id, new.precio,
            inicio, fin_periodo(pr.temporalidad, inicio), 'online');$x$,
                  $x$                        fecha_inicio, fin_periodo, origen, dos_plazos, segundo_plazo)
    values (new.centro_id, new.persona_id, pr.temporada_id, new.id, new.producto_id, new.packs, new.bonificacion_id, new.precio,
            inicio, fin_periodo(pr.temporalidad, inicio), 'online',
            new.dos_plazos, case when new.dos_plazos then new.precio - new.importe_inicial end);$x$);
  if d not like '%new.dos_plazos, case when new.dos_plazos then new.precio - new.importe_inicial end);%'
     or (length(d) - length(replace(d, 'new.dos_plazos, case when new.dos_plazos', ''))) / length('new.dos_plazos, case when new.dos_plazos') <> 2 then
    raise exception 'crear_abono no cambiado';
  end if;
  execute d;
end $$;

-- Segundos plazos pendientes (recepción)
create or replace function public.segundos_plazos(p_centro uuid)
returns table (tipo text, id uuid, persona_id uuid, persona text, concepto text, importe numeric, limite date, pagado_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select 'abono', a.id, a.persona_id, concat_ws(' ', p.nombre, p.apellido1), pr.nombre, a.segundo_plazo,
         make_date(extract(year from t.inicio)::int, 11, 30), a.segundo_plazo_pagado_at
    from abonos a join personas p on p.id = a.persona_id join productos pr on pr.id = a.producto_id join temporadas t on t.id = a.temporada_id
   where a.centro_id = p_centro and a.dos_plazos and a.estado <> 'baja' and privado.es_personal(p_centro)
  union all
  select 'curso', i.id, i.persona_id, concat_ws(' ', p.nombre, p.apellido1), g.nivel || ' · ' || g.codigo, i.segundo_plazo,
         make_date(extract(year from t.inicio)::int, 11, 30), i.segundo_plazo_pagado_at
    from inscripciones i join personas p on p.id = i.persona_id join grupos g on g.id = i.grupo_id join temporadas t on t.id = g.temporada_id
   where i.centro_id = p_centro and i.dos_plazos and i.estado <> 'baja' and privado.es_personal(p_centro)
   order by 8 nulls first, 4
$$;

create or replace function public.cobrar_segundo_plazo(p_tipo text, p_id uuid, p_cobrado boolean default true)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c uuid;
begin
  if p_tipo = 'abono' then select centro_id into c from abonos where id = p_id and dos_plazos;
  elsif p_tipo = 'curso' then select centro_id into c from inscripciones where id = p_id and dos_plazos;
  end if;
  if c is null or not privado.es_personal(c) then raise exception 'No autorizado'; end if;
  if p_tipo = 'abono' then update abonos set segundo_plazo_pagado_at = case when p_cobrado then now() end where id = p_id;
  else update inscripciones set segundo_plazo_pagado_at = case when p_cobrado then now() end where id = p_id; end if;
end $$;

-- Artículos que se venden en recepción (la caja los usará todos; de momento, las ampliaciones)
create table if not exists articulos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  temporada_id uuid not null references temporadas(id),
  codigo text not null,
  categoria text not null,
  nombre text not null,
  precio numeric(10,2) not null,
  activo boolean not null default true,
  orden int not null default 0,
  origen_id uuid,
  unique (temporada_id, codigo)
);
alter table articulos enable row level security;
create policy ver on articulos for select to authenticated using (true);
create policy personal on articulos for all to authenticated using (privado.es_admin(centro_id)) with check (privado.es_admin(centro_id));

create table if not exists ampliaciones (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  abono_id uuid not null references abonos(id) on delete cascade,
  servicio text not null,
  producto_anterior uuid references productos(id),
  producto_nuevo uuid references productos(id),
  precio numeric(10,2) not null,
  por uuid,
  created_at timestamptz not null default now()
);
alter table ampliaciones enable row level security;
create policy ver on ampliaciones for select to authenticated using (privado.es_personal(centro_id) or exists (select 1 from abonos a where a.id = abono_id and privado.es_mi_persona(a.persona_id)));

create or replace function public.ampliar_abono_anual(p_abono uuid, p_servicio text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a abonos; pr productos; nuevo productos; art articulos; hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  select * into a from abonos where id = p_abono;
  if not found or not privado.es_personal(a.centro_id) then raise exception 'No autorizado'; end if;
  select * into pr from productos where id = a.producto_id;
  if pr.temporalidad <> 'anual' or a.estado <> 'activo' then raise exception 'Solo se amplían abonos anuales activos'; end if;
  if extract(month from hoy) not between 2 and 7 then raise exception 'Las ampliaciones son de febrero a julio'; end if;
  if p_servicio not in ('gimnasio', 'balneario') then raise exception 'Servicio no válido'; end if;
  if p_servicio = any (pr.usos_libres) then raise exception 'Este abono ya incluye %', p_servicio; end if;
  select * into nuevo from productos
   where temporada_id = pr.temporada_id and tipo = pr.tipo and temporalidad = 'anual' and modalidad = pr.modalidad
     and num_packs = pr.num_packs and activo and meses is null and not requiere_abono
     and usos_libres @> (pr.usos_libres || p_servicio) and usos_libres <@ (pr.usos_libres || p_servicio);
  if nuevo.id is null then raise exception 'No hay un abono anual con ese servicio añadido'; end if;
  select * into art from articulos where temporada_id = pr.temporada_id and codigo = 'ampliacion_' || p_servicio and activo;
  if art.id is null then raise exception 'Falta el precio de la ampliación'; end if;
  update abonos set producto_id = nuevo.id where id = a.id;
  insert into ampliaciones (centro_id, abono_id, servicio, producto_anterior, producto_nuevo, precio, por)
  values (a.centro_id, a.id, p_servicio, pr.id, nuevo.id, art.precio, auth.uid());
  return jsonb_build_object('abono', nuevo.nombre, 'precio', art.precio);
end $$;

revoke all on function public.segundos_plazos(uuid), public.cobrar_segundo_plazo(text, uuid, boolean), public.ampliar_abono_anual(uuid, text) from public, anon;
grant execute on function public.segundos_plazos(uuid), public.cobrar_segundo_plazo(text, uuid, boolean), public.ampliar_abono_anual(uuid, text) to authenticated;

-- preparar_temporada copia también los meses, «solo abonados» y los artículos
do $$ declare d text; begin
  d := pg_get_functiondef('public.preparar_temporada'::regproc);
  d := replace(d, $x$  insert into productos (centro_id, temporada_id, tipo, temporalidad, modalidad, usos_libres, num_packs, nombre, precio, activo, origen_id)
    select centro_id, nueva, tipo, temporalidad, modalidad, usos_libres, num_packs, nombre, precio, activo, id
      from productos where temporada_id = vieja.id;$x$,
  $x$  insert into productos (centro_id, temporada_id, tipo, temporalidad, modalidad, usos_libres, num_packs, nombre, precio, activo, origen_id, meses, requiere_abono)
    select centro_id, nueva, tipo, temporalidad, modalidad, usos_libres, num_packs, nombre, precio, activo, id, meses, requiere_abono
      from productos where temporada_id = vieja.id;
  insert into articulos (centro_id, temporada_id, codigo, categoria, nombre, precio, activo, orden, origen_id)
    select centro_id, nueva, codigo, categoria, nombre, precio, activo, orden, id from articulos where temporada_id = vieja.id;$x$);
  if d not like '%insert into articulos%' then raise exception 'preparar_temporada no cambiado'; end if;
  execute d;
end $$;

-- Datos de la temporada activa
insert into productos (centro_id, temporada_id, tipo, temporalidad, modalidad, usos_libres, num_packs, nombre, precio, activo, meses, requiere_abono)
select t.centro_id, t.id, 'todo_incluido', 'mensual', 'general', '{piscina,gimnasio,balneario}', 0, x.nombre, x.precio, true, '{9,7}', x.req
  from temporadas t, (values ('Todo incluido de septiembre y julio', 37.10, false),
                             ('Todo incluido de septiembre y julio (abonados)', 23.32, true)) x(nombre, precio, req)
 where t.activa;
insert into articulos (centro_id, temporada_id, codigo, categoria, nombre, precio, orden)
select t.centro_id, t.id, x.codigo, 'ampliacion', x.nombre, x.precio, x.orden
  from temporadas t, (values ('ampliacion_gimnasio', 'Ampliación gimnasio (febrero a julio)', 42.40, 1),
                             ('ampliacion_balneario', 'Ampliación balneario (febrero a julio)', 53.00, 2)) x(codigo, nombre, precio, orden)
 where t.activa;
