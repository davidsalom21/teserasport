-- TeseraSport · Migraciones 011–012: tarea nocturna (aplicadas el 15/12/2026)
create extension if not exists pg_cron;

create or replace function privado.tarea_diaria(p_hoy date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; fin date; bajas int := 0; renovados int := 0; terminados int := 0;
begin
  update abonos set estado = 'baja' where estado = 'baja_solicitada' and baja_efecto < p_hoy;
  get diagnostics bajas = row_count;

  for a in
    select ab.id, ab.fin_periodo, pr.temporalidad from abonos ab join productos pr on pr.id = ab.producto_id
    where ab.estado = 'activo' and ab.fin_periodo < p_hoy and ab.fecha_inicio <= p_hoy
  loop
    fin := a.fin_periodo;
    if a.temporalidad <> 'anual' then
      while fin < p_hoy and extract(month from fin) <> 7 loop
        fin := fin_periodo(a.temporalidad, fin + 1);
      end loop;
    end if;
    if fin < p_hoy then
      update abonos set estado = 'baja', fin_periodo = fin, baja_efecto = fin where id = a.id;
      terminados := terminados + 1;
    else
      update abonos set fin_periodo = fin where id = a.id;
      renovados := renovados + 1;
    end if;
  end loop;

  return jsonb_build_object('bajas', bajas, 'renovados', renovados, 'fin_temporada', terminados);
end $$;
revoke execute on function privado.tarea_diaria(date) from public, anon, authenticated;

-- 02:00 UTC = 03:00 en Carcaixent en invierno (04:00 en verano)
select cron.schedule('teserasport-tarea-diaria', '0 2 * * *', $$select privado.tarea_diaria()$$);
