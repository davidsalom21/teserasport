-- Nivel recomendado por AquaCurs en la renovación
alter table personas add column if not exists codigo_aquacurs integer,
  add column if not exists nivel_recomendado text,
  add column if not exists nivel_recomendado_resultado text,
  add column if not exists nivel_recomendado_at timestamptz;
create unique index if not exists personas_codigo_aquacurs on personas (centro_id, codigo_aquacurs) where codigo_aquacurs is not null;

-- Las familias no pueden tocar estos campos
do $$ declare d text; begin
  d := pg_get_functiondef('privado.proteger_persona'::regproc);
  d := replace(d, 'new.codigo := null; new.bloqueado := false;',
    'new.codigo := null; new.bloqueado := false; new.codigo_aquacurs := null; new.nivel_recomendado := null; new.nivel_recomendado_resultado := null; new.nivel_recomendado_at := null;');
  d := replace(d, 'new.codigo := old.codigo; new.bloqueado := old.bloqueado;',
    'new.codigo := old.codigo; new.bloqueado := old.bloqueado; new.codigo_aquacurs := old.codigo_aquacurs; new.nivel_recomendado := old.nivel_recomendado; new.nivel_recomendado_resultado := old.nivel_recomendado_resultado; new.nivel_recomendado_at := old.nivel_recomendado_at;');
  if d not like '%new.codigo_aquacurs := old.codigo_aquacurs%' then raise exception 'proteger_persona no cambiado'; end if;
  execute d;
end $$;

create or replace function privado.nombre_normal(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(lower(translate(coalesce(t, ''), 'ÀÁÈÉÍÏÒÓÚÜÑÇàáèéíïòóúüñç', 'AAEEIIOOUUNCaaeeiioouunc')), '[^a-z0-9]+', ' ', 'g'))
$$;

-- Lo llama sync-aquacurs (service_role) con la lista de AquaCurs
create or replace function public.aplicar_niveles_aquacurs(p_centro uuid, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare emparejados int; con_nivel int; total int;
begin
  if auth.role() <> 'service_role' then raise exception 'No autorizado'; end if;
  drop table if exists pg_temp.niv;
  create temp table niv on commit drop as
    select (x->>'codusu')::int codusu, x->>'nom' nom, (x->>'naixement')::date naixement, x->>'rec' rec, x->>'resultat' resultat
      from jsonb_array_elements(p_datos) x where x->>'codusu' is not null;
  total := (select count(*) from niv);
  -- Emparejar por nombre completo y fecha de nacimiento, solo si es único en los dos lados
  with c as (
    select p.id, d.codusu from personas p join niv d
      on p.fecha_nacimiento = d.naixement
     and privado.nombre_normal(concat_ws(' ', p.nombre, p.apellido1, p.apellido2)) = privado.nombre_normal(d.nom)
     where p.centro_id = p_centro and p.codigo_aquacurs is null
       and not exists (select 1 from personas o where o.centro_id = p_centro and o.codigo_aquacurs = d.codusu)),
  u as (select * from c where (select count(*) from c c2 where c2.id = c.id) = 1 and (select count(*) from c c2 where c2.codusu = c.codusu) = 1)
  update personas p set codigo_aquacurs = u.codusu from u where p.id = u.id;
  get diagnostics emparejados = row_count;

  update personas p set nivel_recomendado = d.rec, nivel_recomendado_resultado = d.resultat, nivel_recomendado_at = now()
    from niv d where p.centro_id = p_centro and p.codigo_aquacurs = d.codusu
     and (p.nivel_recomendado is distinct from d.rec or p.nivel_recomendado_resultado is distinct from d.resultat);
  update personas p set nivel_recomendado = null, nivel_recomendado_resultado = null, nivel_recomendado_at = null
   where p.centro_id = p_centro and p.nivel_recomendado is not null
     and not exists (select 1 from niv d where d.codusu = p.codigo_aquacurs);
  con_nivel := (select count(*) from personas where centro_id = p_centro and nivel_recomendado is not null);
  return jsonb_build_object('recibidos', total, 'emparejados_ahora', emparejados, 'con_nivel', con_nivel);
end $$;
revoke all on function public.aplicar_niveles_aquacurs(uuid, jsonb) from public, anon, authenticated;

-- Días de preferencia: también vale un grupo del nivel que recomienda AquaCurs, si ya es alumno esta temporada
do $$ declare d text; begin
  d := pg_get_functiondef('privado.validar_curso'::regproc);
  d := replace(d, $x$if not exists (select 1 from inscripciones i where i.persona_id = pe.id and i.grupo_id = g.origen_id and i.estado <> 'baja') then
          raise exception 'Hasta el % solo pueden reservar los alumnos que ya están en este grupo. Después se abren las plazas para todos',$x$,
    $x$if not exists (select 1 from inscripciones i where i.persona_id = pe.id and i.grupo_id = g.origen_id and i.estado <> 'baja')
           and not (pe.nivel_recomendado = g.nivel and exists (
                 select 1 from inscripciones i join grupos gi on gi.id = i.grupo_id join temporadas ti on ti.id = gi.temporada_id
                  where i.persona_id = pe.id and i.estado <> 'baja' and ti.activa)) then
          raise exception 'Hasta el % solo pueden reservar los alumnos que ya están en este grupo o en su nivel recomendado. Después se abren las plazas para todos',$x$);
  if d not like '%pe.nivel_recomendado = g.nivel%' then raise exception 'validar_curso no cambiado'; end if;
  execute d;
end $$;

-- Renovación en el mostrador: para cada curso, también los grupos del nivel recomendado
create or replace function public.renovables_mostrador(p_persona uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare pe personas; act temporadas; sig temporadas; res jsonb := '[]'; r record; pr productos; bo bonificaciones; g2 grupos;
        pc record; pg record; libres int; hecho boolean; v_inicio date; alt jsonb; ga record;
begin
  select * into pe from personas where id = p_persona;
  if not found or not privado.es_personal(pe.centro_id) then raise exception 'No autorizado'; end if;
  select * into act from temporadas where centro_id = pe.centro_id and activa;
  select * into sig from temporadas t where t.centro_id = pe.centro_id and t.inicio > act.inicio order by t.inicio limit 1;
  if sig.id is null then
    return jsonb_build_object('temporada', null, 'items', '[]'::jsonb);
  end if;
  v_inicio := make_date(extract(year from sig.inicio)::int, 10, 1);

  for r in select a.*, x.nombre as persona_nombre, x.apellido1, p.nombre as producto_nombre
             from abonos a join personas x on x.id = a.persona_id join productos p on p.id = a.producto_id
            where a.temporada_id = act.id and a.estado <> 'baja'
              and (a.persona_id = pe.id or (pe.familia_id is not null and x.familia_id = pe.familia_id))
            order by x.cabeza_familia desc nulls last, x.nombre loop
    select * into pr from productos where origen_id = r.producto_id and temporada_id = sig.id and activo;
    bo := null;
    if r.bonificacion_id is not null then
      select * into bo from bonificaciones where origen_id = r.bonificacion_id and temporada_id = sig.id and activa;
    end if;
    hecho := exists (select 1 from abonos a where a.persona_id = r.persona_id and a.temporada_id = sig.id and a.estado <> 'baja')
          or exists (select 1 from solicitudes s join productos px on px.id = s.producto_id
                      where s.persona_id = r.persona_id and px.temporada_id = sig.id
                        and s.estado in ('borrador','enviada','en_revision','requiere_correccion','aprobada'));
    res := res || jsonb_build_object(
      'tipo', 'abono', 'id', r.id, 'persona_id', r.persona_id, 'persona', r.persona_nombre || ' ' || coalesce(r.apellido1, ''),
      'actual', r.producto_nombre, 'packs', r.packs, 'baja_pedida', r.estado = 'baja_solicitada',
      'nuevo_id', pr.id, 'nuevo', pr.nombre, 'temporalidad', pr.temporalidad,
      'bonificacion', bo.nombre, 'bonificacion_perdida', r.bonificacion_id is not null and bo.id is null,
      'justificante', case when bo.renovar_documento then bo.documento_requerido end,
      'precio', case when pr.id is not null then precio_final(pr.id, bo.id) end,
      'hecho', hecho);
  end loop;

  for r in select i.*, x.nombre as persona_nombre, x.apellido1, x.nivel_recomendado, x.nivel_recomendado_resultado,
                  x.codigo_aquacurs, g.nivel, g.codigo
             from inscripciones i join personas x on x.id = i.persona_id join grupos g on g.id = i.grupo_id
            where g.temporada_id = act.id and i.estado <> 'baja'
              and (i.persona_id = pe.id or (pe.familia_id is not null and x.familia_id = pe.familia_id))
            order by x.cabeza_familia desc nulls last, x.nombre loop
    select * into g2 from grupos where origen_id = r.grupo_id and temporada_id = sig.id and activo;
    pc := null; libres := null;
    if g2.id is not null then
      select * into pc from precio_curso(g2.id, r.persona_id, v_inicio, r.dias);
      select * into pg from plazas_grupos(pe.centro_id) p where p.grupo_id = g2.id;
      libres := case when r.dias is not null then coalesce((pg.por_dia->>r.dias[1])::int, 0) else pg.libres end;
    end if;
    -- Ya renovado: cualquier plaza o reserva en un grupo de la temporada siguiente que salga de este o de su nivel recomendado
    hecho := exists (select 1 from inscripciones i join grupos gx on gx.id = i.grupo_id
                      where i.persona_id = r.persona_id and gx.temporada_id = sig.id and i.estado <> 'baja'
                        and (gx.origen_id = r.grupo_id or gx.nivel = r.nivel_recomendado))
          or exists (select 1 from solicitudes s join grupos gx on gx.id = s.grupo_id
                      where s.persona_id = r.persona_id and s.tipo = 'curso' and gx.temporada_id = sig.id
                        and (gx.origen_id = r.grupo_id or gx.nivel = r.nivel_recomendado)
                        and s.estado in ('borrador','enviada','en_revision','requiere_correccion','aprobada'));
    alt := '[]';
    if r.nivel_recomendado is not null and r.nivel_recomendado <> r.nivel then
      for ga in select gx.*, p.libres l, p.por_dia from grupos gx join plazas_grupos(pe.centro_id) p on p.grupo_id = gx.id
                 where gx.temporada_id = sig.id and gx.activo and gx.nivel = r.nivel_recomendado
                   and (r.dias is null or r.dias[1] = any(gx.dias_sueltos))
                 order by gx.dias, gx.hora_inicio loop
        select * into pc from precio_curso(ga.id, r.persona_id, v_inicio, r.dias);
        alt := alt || jsonb_build_object('id', ga.id, 'nivel', ga.nivel, 'codigo', ga.codigo, 'dias', ga.dias,
          'hora_inicio', ga.hora_inicio, 'hora_fin', ga.hora_fin, 'temporalidad', ga.temporalidad,
          'libres', case when r.dias is not null then coalesce((ga.por_dia->>r.dias[1])::int, 0) else ga.l end,
          'precio', pc.precio, 'tarifa', pc.tarifa);
      end loop;
      if g2.id is not null then select * into pc from precio_curso(g2.id, r.persona_id, v_inicio, r.dias); else pc := null; end if;
    end if;
    res := res || jsonb_build_object(
      'tipo', 'curso', 'id', r.id, 'persona_id', r.persona_id, 'persona', r.persona_nombre || ' ' || coalesce(r.apellido1, ''),
      'actual', r.nivel || ' · ' || r.codigo, 'nivel', r.nivel, 'dias', r.dias, 'baja_pedida', r.estado = 'baja_solicitada',
      'nuevo_id', g2.id, 'grupo', case when g2.id is not null then jsonb_build_object(
          'nivel', g2.nivel, 'codigo', g2.codigo, 'dias', g2.dias, 'hora_inicio', g2.hora_inicio, 'hora_fin', g2.hora_fin, 'temporalidad', g2.temporalidad) end,
      'precio', pc.precio, 'tarifa', pc.tarifa, 'libres', libres, 'hecho', hecho,
      'recomendado', r.nivel_recomendado, 'resultado', r.nivel_recomendado_resultado, 'con_aquacurs', r.codigo_aquacurs is not null,
      'alternativas', alt);
  end loop;

  return jsonb_build_object('temporada', jsonb_build_object('id', sig.id, 'nombre', sig.nombre, 'inicio', sig.inicio,
           'renovacion_desde', sig.renovacion_desde, 'apertura_general', sig.apertura_general, 'publicada', sig.publicada),
         'items', res);
end $$;

-- p_items: [{"tipo":"abono"|"curso","id":uuid,"grupo":uuid opcional (otro grupo de la temporada siguiente)}]
create or replace function public.renovar_mostrador(p_items jsonb, p_cobrado boolean default true)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare it jsonb; a abonos; i inscripciones; pr productos; bo bonificaciones; g grupos; g2 grupos; sig temporadas;
        sid uuid; hechos jsonb := '[]';
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'No hay nada que renovar'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if it->>'tipo' = 'abono' then
      select * into a from abonos where id = (it->>'id')::uuid;
      if not found or not privado.es_personal(a.centro_id) then raise exception 'Abono no válido'; end if;
      select * into sig from temporadas t where t.centro_id = a.centro_id and t.inicio > (select x.inicio from temporadas x where x.id = a.temporada_id)
       order by t.inicio limit 1;
      if sig.id is null then raise exception 'La temporada siguiente no está preparada'; end if;
      select * into pr from productos where origen_id = a.producto_id and temporada_id = sig.id and activo;
      if pr.id is null then raise exception 'Este abono no existe en la temporada %', sig.nombre; end if;
      if exists (select 1 from abonos x where x.persona_id = a.persona_id and x.temporada_id = sig.id and x.estado <> 'baja')
         or exists (select 1 from solicitudes s join productos px on px.id = s.producto_id
                     where s.persona_id = a.persona_id and px.temporada_id = sig.id
                       and s.estado in ('borrador','enviada','en_revision','requiere_correccion','aprobada')) then
        raise exception 'Ya hay una renovación de abono para la temporada %', sig.nombre;
      end if;
      bo := null;
      if a.bonificacion_id is not null then
        select * into bo from bonificaciones where origen_id = a.bonificacion_id and temporada_id = sig.id and activa;
      end if;
      insert into solicitudes (persona_id, tipo, producto_id, packs, bonificacion_id, estado, revisada_por, revisada_at)
      values (a.persona_id, 'renovacion', pr.id, a.packs, bo.id, 'aprobada', auth.uid(), now())
      returning id into sid;
    elsif it->>'tipo' = 'curso' then
      select * into i from inscripciones where id = (it->>'id')::uuid;
      if not found or not privado.es_personal(i.centro_id) then raise exception 'Inscripción no válida'; end if;
      select * into g from grupos where id = i.grupo_id;
      select * into sig from temporadas t where t.centro_id = g.centro_id
         and t.inicio > (select x.inicio from temporadas x where x.id = g.temporada_id) order by t.inicio limit 1;
      if sig.id is null then raise exception 'La temporada siguiente no está preparada'; end if;
      if it->>'grupo' is not null then
        select * into g2 from grupos where id = (it->>'grupo')::uuid and temporada_id = sig.id and activo;
        if g2.id is null then raise exception 'El grupo elegido no es de la temporada %', sig.nombre; end if;
      else
        select * into g2 from grupos where origen_id = g.id and temporada_id = sig.id and activo;
        if g2.id is null then raise exception 'El grupo % no está en la temporada siguiente', g.codigo; end if;
      end if;
      if i.dias is not null and not (i.dias[1] = any(g2.dias_sueltos)) then
        raise exception 'En el grupo % no se puede venir solo ese día', g2.codigo;
      end if;
      if exists (select 1 from solicitudes s join grupos gx on gx.id = s.grupo_id
                  where s.persona_id = i.persona_id and s.tipo = 'curso' and gx.temporada_id = sig.id
                    and (gx.id = g2.id or gx.origen_id = g.id)
                    and s.estado in ('borrador','enviada','en_revision','requiere_correccion','aprobada')) then
        raise exception 'Ya hay una reserva para la temporada % de este curso', sig.nombre;
      end if;
      insert into solicitudes (persona_id, tipo, grupo_id, dias, estado, revisada_por, revisada_at)
      values (i.persona_id, 'curso', g2.id, i.dias, 'aprobada', auth.uid(), now())
      returning id into sid;
    else
      raise exception 'Tipo no válido';
    end if;
    if p_cobrado then
      update solicitudes set estado = 'completada' where id = sid;
      update abonos set origen = 'recepcion' where solicitud_id = sid;
    end if;
    hechos := hechos || to_jsonb(sid);
  end loop;
  return hechos;
end $$;

-- Clave para leer los niveles de AquaCurs: guardada en Vault con el nombre 'aquacurs_niveles' (no está en el repositorio).
-- public.clave_aquacurs() la devuelve solo a service_role (la usa la función sync-aquacurs).
