-- 035 Carga inicial desde AquaCurs: los alumnos actuales pasan a TeseraSport como fichas sin cuenta,
-- con sus cursos. Los hermanos (mismo correo) van en la misma familia. Cuando la familia se registra
-- con ese correo (confirmado), ve a sus hijos y sus cursos.

alter table personas add column if not exists importada_aquacurs_at timestamptz;
alter table personas add column if not exists revisar_nombre boolean not null default false;

-- AquaCurs guarda el nombre en un solo campo: «Nombre Apellido1 Apellido2».
-- Los dos últimos bloques son los apellidos (con «de», «del», «la»… pegados al apellido que sigue).
create or replace function privado.partir_nombre(t text, out nombre text, out apellido1 text, out apellido2 text, out dudoso boolean)
language plpgsql immutable set search_path to 'public' as $$
declare w text[]; bloques text[] := '{}'; actual text := null; i int; n int;
  part constant text[] := array['de','del','la','las','los','i','y','da','dos','van','von'];
begin
  t := btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g'));
  if t = upper(t) or t = lower(t) then t := initcap(lower(t)); end if;
  w := regexp_split_to_array(t, ' ');
  n := coalesce(array_length(w, 1), 0);
  -- Se agrupa de derecha a izquierda: una partícula se une a la palabra que la sigue
  for i in reverse n .. 1 loop
    if actual is not null and lower(w[i]) = any(part) then
      actual := w[i] || ' ' || actual;
    else
      if actual is not null then bloques := array_prepend(actual, bloques); end if;
      actual := w[i];
    end if;
  end loop;
  if actual is not null then bloques := array_prepend(actual, bloques); end if;
  n := coalesce(array_length(bloques, 1), 0);
  -- Una partícula al principio (p. ej. «De la Fuente…») no es nombre: es dudoso
  if n >= 3 then
    nombre := array_to_string(bloques[1:n-2], ' '); apellido1 := bloques[n-1]; apellido2 := bloques[n];
    dudoso := n <> 3;
  elsif n = 2 then
    nombre := bloques[1]; apellido1 := bloques[2]; apellido2 := null; dudoso := true;
  else
    nombre := coalesce(bloques[1], '?'); apellido1 := '?'; apellido2 := null; dudoso := true;
  end if;
end $$;

-- p_datos: lo que devuelve alumnes_per_teserasport de AquaCurs. Con p_aplicar = false solo cuenta.
create or replace function public.carga_inicial_aquacurs(p_centro uuid, p_datos jsonb, p_aplicar boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  temp temporadas; a jsonb; gr jsonb; pe personas; g grupos; pn record; fam uuid; n int;
  v_dias text[]; v_ini date; v_temp temporalidad; pc record;
  c_total int := 0; c_nuevas int := 0; c_ya int := 0; c_insc int := 0; c_insc_ya int := 0; c_dudosos int := 0; c_fam int := 0;
  sin_grupo jsonb := '{}'; errores jsonb := '[]'; dudosos jsonb := '[]'; sin_fecha int := 0;
begin
  if not privado.es_admin(p_centro) then raise exception 'Solo un administrador puede hacer la carga inicial'; end if;
  select * into temp from temporadas where centro_id = p_centro and activa order by inicio desc limit 1;
  if temp.id is null then raise exception 'No hay temporada activa'; end if;
  if jsonb_typeof(p_datos) <> 'array' then raise exception 'Datos de AquaCurs no válidos'; end if;

  create temp table if not exists carga_fam (email text primary key, familia uuid) on commit drop;
  delete from carga_fam;

  for a in select * from jsonb_array_elements(p_datos) loop
    c_total := c_total + 1;
    begin
      select * into pn from privado.partir_nombre(a->>'nom');
      if a->>'naixement' is null then sin_fecha := sin_fecha + 1; end if;
      -- ¿Ya está en TeseraSport? Por código de AquaCurs o por nombre completo y fecha (única)
      pe := null;
      select * into pe from personas where centro_id = p_centro and codigo_aquacurs = (a->>'codusu')::int limit 1;
      if pe.id is null and a->>'naixement' is not null then
        select count(*) into n from personas x where x.centro_id = p_centro and x.fecha_nacimiento = (a->>'naixement')::date
          and privado.nombre_normal(concat_ws(' ', x.nombre, x.apellido1, x.apellido2)) = privado.nombre_normal(a->>'nom');
        if n = 1 then
          select * into pe from personas x where x.centro_id = p_centro and x.fecha_nacimiento = (a->>'naixement')::date
            and privado.nombre_normal(concat_ws(' ', x.nombre, x.apellido1, x.apellido2)) = privado.nombre_normal(a->>'nom');
        end if;
      end if;

      if pe.id is not null then
        c_ya := c_ya + 1;
        if p_aplicar and pe.codigo_aquacurs is null then
          update personas set codigo_aquacurs = (a->>'codusu')::int where id = pe.id;
        end if;
      else
        c_nuevas := c_nuevas + 1;
        if pn.dudoso then
          c_dudosos := c_dudosos + 1;
          if jsonb_array_length(dudosos) < 60 then
            dudosos := dudosos || jsonb_build_object('codusu', a->'codusu', 'nom', a->>'nom', 'nombre', pn.nombre, 'apellido1', pn.apellido1, 'apellido2', pn.apellido2);
          end if;
        end if;
        if p_aplicar then
          fam := null;
          if a->>'email' is not null then
            select familia into fam from carga_fam where email = lower(a->>'email');
            if fam is null then
              -- Hermanos de una carga anterior con el mismo correo
              select familia_id into fam from personas where centro_id = p_centro and importada_aquacurs_at is not null
                and lower(resp_email) = lower(a->>'email') and familia_id is not null limit 1;
              if fam is null then insert into familias (centro_id) values (p_centro) returning id into fam; c_fam := c_fam + 1; end if;
              insert into carga_fam values (lower(a->>'email'), fam);
            end if;
          end if;
          insert into personas (centro_id, nombre, apellido1, apellido2, fecha_nacimiento, resp_email, codigo_aquacurs,
                                familia_id, importada_aquacurs_at, revisar_nombre)
          values (p_centro, pn.nombre, pn.apellido1, pn.apellido2, (a->>'naixement')::date, lower(a->>'email'), (a->>'codusu')::int,
                  fam, now(), pn.dudoso)
          returning * into pe;
        end if;
      end if;

      for gr in select * from jsonb_array_elements(coalesce(a->'grups', '[]')) loop
        select * into g from grupos where temporada_id = temp.id and codigo = gr->>'codi' and activo;
        if g.id is null then
          sin_grupo := jsonb_set(sin_grupo, array[gr->>'codi'], to_jsonb(coalesce((sin_grupo->>(gr->>'codi'))::int, 0) + 1));
          continue;
        end if;
        v_dias := case when jsonb_typeof(gr->'dies') = 'array'
                       then array(select privado.dia_teserasport(d) from jsonb_array_elements_text(gr->'dies') d) end;
        if v_dias is not null and (array_length(v_dias, 1) is null or v_dias @> g.dias) then v_dias := null; end if;
        if pe.id is not null and exists (select 1 from inscripciones i where i.persona_id = pe.id and i.grupo_id = g.id and i.estado <> 'baja') then
          c_insc_ya := c_insc_ya + 1; continue;
        end if;
        c_insc := c_insc + 1;
        if not p_aplicar and v_dias is not null and array_length(v_dias, 1) = 1 and array_length(g.dias, 1) > 1
           and not (v_dias[1] = any(coalesce(g.dias_sueltos, '{}'))) then
          errores := errores || jsonb_build_object('codusu', a->'codusu', 'nom', a->>'nom', 'grupo', g.codigo,
            'error', format('En el grupo %s no está permitido venir solo el %s', g.codigo, v_dias[1]));
        end if;
        if p_aplicar then
         begin
          v_temp := case when v_dias is not null and array_length(v_dias, 1) = 1 and array_length(g.dias, 1) > 1 then 'anual' else g.temporalidad end;
          v_ini := case when v_temp = 'anual' then temp.inicio
                        when extract(month from hoy) between 1 and 3 then make_date(extract(year from hoy)::int, 1, 1)
                        when extract(month from hoy) between 4 and 6 then make_date(extract(year from hoy)::int, 4, 1)
                        else temp.inicio end;
          select * into pc from public.precio_curso(g.id, pe.id, v_ini, v_dias);
          insert into inscripciones (centro_id, persona_id, grupo_id, tarifa, precio, fecha_inicio, fin_periodo, estado, dias, temporalidad)
          values (p_centro, pe.id, g.id, pc.tarifa, pc.precio_periodo, v_ini, public.fin_periodo_curso(v_temp, v_ini), 'activa', v_dias, v_temp);
         exception when others then
          c_insc := c_insc - 1;
          errores := errores || jsonb_build_object('codusu', a->'codusu', 'nom', a->>'nom', 'grupo', g.codigo, 'error', sqlerrm);
         end;
        end if;
      end loop;
    exception when others then
      errores := errores || jsonb_build_object('codusu', a->'codusu', 'nom', a->>'nom', 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('aplicado', p_aplicar, 'alumnos', c_total, 'fichas_nuevas', c_nuevas, 'ya_estaban', c_ya,
    'inscripciones_nuevas', c_insc, 'inscripciones_ya', c_insc_ya, 'familias_nuevas', c_fam, 'nombres_a_revisar', c_dudosos,
    'muestra_nombres', dudosos, 'sin_fecha', sin_fecha, 'grupos_no_encontrados', sin_grupo, 'errores', errores);
end $$;
revoke all on function public.carga_inicial_aquacurs(uuid, jsonb, boolean) from public, anon;
grant execute on function public.carga_inicial_aquacurs(uuid, jsonb, boolean) to authenticated;

-- Fichas importadas que esperan a su familia (correo confirmado)
create or replace function public.hijos_por_reclamar() returns int
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from personas p
   where p.importada_aquacurs_at is not null and p.gestionada_por is null and p.auth_user_id is null
     and lower(p.resp_email) = (select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null);
$$;

create or replace function public.reclamar_hijos() returns int
language plpgsql security definer set search_path to 'public' as $$
declare yo personas; correo text; fam uuid; n int; viejas uuid[];
begin
  select lower(u.email) into correo from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if correo is null then raise exception 'Confirma primero tu correo'; end if;
  select * into yo from personas where auth_user_id = auth.uid();
  if yo.id is null then raise exception 'Primero completa tus propios datos'; end if;
  perform set_config('teserasport.reclamando', '1', true);
  perform set_config('teserasport.familia', '1', true);
  fam := yo.familia_id;
  if fam is null then
    select p.familia_id into fam from personas p where p.centro_id = yo.centro_id and p.importada_aquacurs_at is not null
       and p.gestionada_por is null and p.auth_user_id is null and lower(p.resp_email) = correo and p.familia_id is not null limit 1;
    if fam is null then insert into familias (centro_id) values (yo.centro_id) returning id into fam; end if;
    update personas set familia_id = fam, cabeza_familia = true where id = yo.id;
  end if;
  select array_agg(distinct p.familia_id) into viejas from personas p
   where p.centro_id = yo.centro_id and p.importada_aquacurs_at is not null and p.gestionada_por is null
     and p.auth_user_id is null and lower(p.resp_email) = correo and p.familia_id is not null and p.familia_id <> fam;
  update personas p set gestionada_por = auth.uid(), familia_id = fam, relacion = coalesce(relacion, 'hijo/a')
   where p.centro_id = yo.centro_id and p.importada_aquacurs_at is not null and p.gestionada_por is null
     and p.auth_user_id is null and lower(p.resp_email) = correo;
  get diagnostics n = row_count;
  -- Familias de la carga que se han quedado vacías
  delete from familias f where f.id = any(coalesce(viejas, '{}')) and not exists (select 1 from personas p where p.familia_id = f.id);
  perform set_config('teserasport.reclamando', '', true);
  perform set_config('teserasport.familia', '', true);
  return n;
end $$;
revoke all on function public.hijos_por_reclamar(), public.reclamar_hijos() from public, anon;
grant execute on function public.hijos_por_reclamar(), public.reclamar_hijos() to authenticated;

-- El usuario puede quedarse la gestión de sus hijos importados solo a través de reclamar_hijos
do $$ declare d text; begin
  d := pg_get_functiondef('privado.proteger_persona'::regproc);
  d := replace(d, $x$      new.gestionada_por := old.gestionada_por;$x$,
    $x$      if coalesce(current_setting('teserasport.reclamando', true), '') <> '1' then
        new.gestionada_por := old.gestionada_por;
      end if;$x$);
  if d not like '%teserasport.reclamando%' then raise exception 'proteger_persona no cambiado'; end if;
  execute d;
end $$;

-- Para la función carga-aquacurs: ¿quien llama es administrador?
create or replace function public.soy_admin(p_centro uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$ select privado.es_admin(p_centro) $$;
revoke all on function public.soy_admin(uuid) from public, anon;
grant execute on function public.soy_admin(uuid) to authenticated;
