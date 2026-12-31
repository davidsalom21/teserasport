-- 037 Normativa general (sept. 2021), 22.3: ratios mínimas para que salga un curso acuático.
-- cursos.minimo_alumnos (por tipo) y grupos.minimo_alumnos (si un grupo concreto tiene otro mínimo).
alter table cursos add column if not exists minimo_alumnos smallint;
alter table grupos add column if not exists minimo_alumnos smallint;
update cursos set minimo_alumnos = case codigo
  when 'bebes_padres' then 4 when 'bebes_2' then 4 when 'infantil' then 5 when 'ninos' then 6 when 'adultos' then 6
  when 'terapeutica' then 5 when 'aquagym' then 8 when 'aquafitness' then 8
  when 'int_ninos' then 5 when 'int_adultos' then 6 when 'int_bebes_padres' then 4 when 'int_bebes' then 4
  when 'int_terapeutica' then 5 when 'int_aquaerobic' then 8 end
where minimo_alumnos is null;
-- preparar_temporada copia los mínimos (ver la migración aplicada para el detalle del cambio)
