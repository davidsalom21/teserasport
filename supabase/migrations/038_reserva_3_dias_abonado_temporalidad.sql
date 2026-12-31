-- 038 Decisiones de David (31/12/2026)
-- 1) La plaza aprobada se guarda 3 días: se avisa por correo y, si no se paga, se pierde.
update centros set dias_reserva_pago = 3;
alter table centros alter column dias_reserva_pago set default 3;
-- 2) 30 % de abonado en cursos: el abono tiene que durar como mínimo lo mismo que el curso
--    (anual vale para todo; trimestral para trimestrales e intensivos; mensual solo para intensivos).
--    precio_curso: es_abonado compara anual=3, trimestral=2, mensual=1 (abono >= curso).
