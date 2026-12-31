-- 036 Cursillos intensivos (verano): grupos con fechas propias y precio mensual por número de sesiones.
-- En la ordenanza son paquetes de 8, 12, 16 o 20 sesiones al mes = 2, 3, 4 o 5 días a la semana.

alter table grupos add column if not exists fecha_inicio date;
alter table grupos add column if not exists fecha_fin date;
alter table grupos drop constraint if exists grupos_fechas_ok;
alter table grupos add constraint grupos_fechas_ok check (fecha_inicio is null or (fecha_fin is not null and fecha_fin >= fecha_inicio));
alter table cursos add column if not exists intensivo boolean not null default false;
-- Mensual solo para los cursillos con fechas
alter table cursos_tarifas drop constraint if exists cursos_tarifas_temporalidad_check;
alter table cursos_tarifas add constraint cursos_tarifas_temporalidad_check check (temporalidad in ('trimestral', 'anual', 'mensual'));
alter table grupos drop constraint if exists grupos_temporalidad_check;
alter table grupos add constraint grupos_temporalidad_check check (temporalidad in ('trimestral', 'anual') or (temporalidad = 'mensual' and fecha_inicio is not null));

-- Mensual: hasta el último día del mes
create or replace function public.fin_periodo_curso(p_temp temporalidad, p_fecha date) returns date
language sql immutable set search_path to 'public' as $$
  select case
    when p_temp = 'mensual' then (date_trunc('month', p_fecha) + interval '1 month - 1 day')::date
    when p_temp = 'anual' then make_date(extract(year from p_fecha)::int + case when extract(month from p_fecha) >= 7 then 1 else 0 end, 6, 30)
    when extract(month from p_fecha) between 1 and 3 then make_date(extract(year from p_fecha)::int, 3, 31)
    when extract(month from p_fecha) between 4 and 6 then make_date(extract(year from p_fecha)::int, 6, 30)
    else make_date(extract(year from p_fecha)::int, 12, 31) end;
$$;

do $$ declare d text; begin
  -- precio_curso: un grupo con fechas se paga entero; el cambio a trimestral de 1 sesión solo vale para el anual
  d := pg_get_functiondef('public.precio_curso'::regproc);
  d := replace(d, $x$  if temp = 'trimestral' then
    fin := fin_periodo_curso('trimestral', p_inicio);$x$,
  $x$  if g.fecha_inicio is not null then
    return query select mejor, tar, mejor, n; return;
  end if;
  if temp = 'trimestral' then
    fin := fin_periodo_curso('trimestral', p_inicio);$x$);
  d := replace(d, $x$  elsif extract(month from p_inicio) between 1 and 6 then$x$, $x$  elsif temp = 'anual' and extract(month from p_inicio) between 1 and 6 then$x$);
  if d not like '%g.fecha_inicio is not null%' or d not like '%temp = ''anual'' and extract%' then raise exception 'precio_curso no cambiado'; end if;
  execute d;

  -- validar_curso: en un grupo con fechas, el curso empieza el primer día del cursillo
  d := pg_get_functiondef('privado.validar_curso'::regproc);
  d := replace(d, $x$  if tp.inicio > current_date then
    if not privado.es_personal(g.centro_id) then$x$,
  $x$  if g.fecha_inicio is not null then
    if g.fecha_fin < current_date then raise exception 'Este cursillo ya ha terminado'; end if;
    s.inicio_curso := g.fecha_inicio;
  elsif tp.inicio > current_date then
    if not privado.es_personal(g.centro_id) then$x$);
  if d not like '%Este cursillo ya ha terminado%' then raise exception 'validar_curso no cambiado'; end if;
  execute d;

  -- crear_abono: la inscripción de un cursillo acaba el último día del cursillo
  d := pg_get_functiondef('privado.crear_abono'::regproc);
  d := replace(d, $x$            fin_periodo_curso(case when new.dias is not null then 'anual'::temporalidad else g.temporalidad end, new.inicio_curso),$x$,
  $x$            coalesce(g.fecha_fin, fin_periodo_curso(case when new.dias is not null then 'anual'::temporalidad else g.temporalidad end, new.inicio_curso)),$x$);
  if d not like '%coalesce(g.fecha_fin%' then raise exception 'crear_abono no cambiado'; end if;
  execute d;

  -- preparar_temporada: los cursillos con fechas no se copian (cada verano se crean de nuevo)
  d := pg_get_functiondef('public.preparar_temporada'::regproc);
  d := replace(d, $x$        from grupos where curso_id = c.id;$x$, $x$        from grupos where curso_id = c.id and fecha_inicio is null;$x$);
  d := replace(d, $x$insert into cursos (centro_id, temporada_id, codigo, nombre, descripcion, edad_min_meses, edad_max_meses, orden, origen_id)
    values (c.centro_id, nueva, c.codigo, c.nombre, c.descripcion, c.edad_min_meses, c.edad_max_meses, c.orden, c.id)$x$,
                  $x$insert into cursos (centro_id, temporada_id, codigo, nombre, descripcion, edad_min_meses, edad_max_meses, orden, origen_id, intensivo)
    values (c.centro_id, nueva, c.codigo, c.nombre, c.descripcion, c.edad_min_meses, c.edad_max_meses, c.orden, c.id, c.intensivo)$x$);
  if d not like '%fecha_inicio is null%' or d not like '%c.intensivo)%' then raise exception 'preparar_temporada no cambiado'; end if;
  execute d;

  -- carga inicial: los cursos de la piscina empiezan el 1 de octubre
  d := pg_get_functiondef('public.carga_inicial_aquacurs'::regproc);
  d := replace(d, $x$          v_ini := case when v_temp = 'anual' then temp.inicio$x$,
                  $x$          v_ini := case when v_temp = 'anual' then make_date(extract(year from temp.inicio)::int, 10, 1)$x$);
  d := replace(d, $x$                        else temp.inicio end;$x$, $x$                        else make_date(extract(year from temp.inicio)::int, 10, 1) end;$x$);
  if d not like '%10, 1) end;%' then raise exception 'carga no cambiada'; end if;
  execute d;
end $$;

-- Cursos intensivos de la ordenanza (temporada activa). Precio mensual: 2 días = 8 sesiones, 3 = 12, 4 = 16, 5 = 20.
with t as (select id, centro_id from temporadas where activa),
c as (
  insert into cursos (centro_id, temporada_id, codigo, nombre, descripcion, edad_min_meses, edad_max_meses, orden, intensivo)
  select t.centro_id, t.id, x.codigo, x.nombre, x.descr, x.emin, x.emax, x.orden, true
  from t, (values
    ('int_ninos', 'Cursillo intensivo: niños e infantil', 'De 3 a 13 años. Paquetes de 8, 12, 16 o 20 sesiones al mes.', 36, 167, 20),
    ('int_adultos', 'Cursillo intensivo: adultos', 'Paquetes de 8, 12, 16 o 20 sesiones al mes.', 168, null, 21),
    ('int_bebes_padres', 'Cursillo intensivo: bebés con padres', 'De 6 meses a 2 años, con madre o padre en el agua.', 6, 23, 22),
    ('int_bebes', 'Cursillo intensivo: bebés sin padres', 'Niños de 2 años, ya sin padres en el agua.', 24, 35, 23),
    ('int_terapeutica', 'Cursillo intensivo: gimnasia terapéutica', 'Ejercicio suave en la piscina pequeña.', 168, null, 24),
    ('int_aquaerobic', 'Cursillo intensivo: aquaeróbic', 'Gimnasia en el agua con música.', 168, null, 25)
  ) as x(codigo, nombre, descr, emin, emax, orden)
  where not exists (select 1 from cursos k where k.temporada_id = t.id and k.codigo = x.codigo)
  returning id, codigo)
insert into cursos_tarifas (curso_id, temporalidad, sesiones, general, hermano)
select c.id, 'mensual', p.ses, p.precio, null
from c join (values
  ('int_ninos', 2, 32.00), ('int_ninos', 3, 38.00), ('int_ninos', 4, 44.50), ('int_ninos', 5, 51.00),
  ('int_adultos', 2, 32.00), ('int_adultos', 3, 45.50), ('int_adultos', 4, 52.50), ('int_adultos', 5, 59.50),
  ('int_bebes_padres', 2, 44.50), ('int_bebes_padres', 3, 63.00), ('int_bebes_padres', 4, 71.50), ('int_bebes_padres', 5, 80.00),
  ('int_bebes', 2, 53.00), ('int_bebes', 3, 70.00), ('int_bebes', 4, 79.00), ('int_bebes', 5, 88.00),
  ('int_terapeutica', 2, 27.50), ('int_terapeutica', 3, 33.00), ('int_terapeutica', 4, 37.00), ('int_terapeutica', 5, 41.00),
  ('int_aquaerobic', 2, 32.00), ('int_aquaerobic', 3, 39.00), ('int_aquaerobic', 4, 45.50), ('int_aquaerobic', 5, 52.00)
) as p(codigo, ses, precio) on p.codigo = c.codigo;
