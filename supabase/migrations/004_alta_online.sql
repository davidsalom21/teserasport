-- TeseraSport · Migración 004: el servidor fija precio y estado de las solicitudes,
-- protege campos de la ficha y crea el almacén privado de justificantes.

create or replace function privado.validar_solicitud()
returns trigger language plpgsql security definer set search_path = public as $$
declare pr productos%rowtype; pe personas%rowtype; n int;
begin
  select * into pe from personas where id = new.persona_id;
  if not found then raise exception 'Persona no encontrada'; end if;
  new.centro_id := pe.centro_id;

  if new.producto_id is not null then
    select * into pr from productos where id = new.producto_id;
    if pr.centro_id <> pe.centro_id then raise exception 'Producto de otro centro'; end if;
    n := coalesce(array_length(new.packs, 1), 0);
    if pr.tipo in ('pack','combinado') and n <> pr.num_packs then
      raise exception 'Hay que elegir % pack(s)', pr.num_packs;
    end if;
    if pr.tipo in ('abono','todo_incluido') and n > 0 then new.packs := '{}'; end if;
    if exists (select 1 from unnest(new.packs) p
               where p not in (select codigo from servicios where centro_id = pe.centro_id and tipo = 'actividad')) then
      raise exception 'Pack no válido';
    end if;
    new.precio := precio_final(new.producto_id, new.bonificacion_id);
  end if;

  if not privado.es_personal(pe.centro_id) then
    if tg_op = 'INSERT' and new.estado not in ('borrador','enviada') then new.estado := 'enviada'; end if;
    if tg_op = 'UPDATE' then
      if new.estado not in ('borrador','enviada') then raise exception 'Estado no permitido'; end if;
      new.revisada_por := old.revisada_por; new.revisada_at := old.revisada_at;
      new.motivo_correccion := old.motivo_correccion;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger validar_solicitud before insert or update on solicitudes
  for each row execute function privado.validar_solicitud();

create or replace function privado.proteger_persona()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not privado.es_personal(coalesce(new.centro_id, old.centro_id)) then
    if tg_op = 'INSERT' then
      new.codigo := null; new.bloqueado := false; new.familia_id := null; new.cabeza_familia := false;
    else
      new.codigo := old.codigo; new.bloqueado := old.bloqueado; new.centro_id := old.centro_id;
      new.familia_id := old.familia_id; new.cabeza_familia := old.cabeza_familia;
      new.auth_user_id := old.auth_user_id;
    end if;
  end if;
  return new;
end $$;

create trigger proteger_persona before insert or update on personas
  for each row execute function privado.proteger_persona();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('justificantes', 'justificantes', false, 5242880, array['application/pdf','image/jpeg','image/png','image/heic','image/webp'])
on conflict (id) do nothing;

create policy "justificantes_subir_propios" on storage.objects for insert to authenticated
  with check (bucket_id = 'justificantes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "justificantes_ver" on storage.objects for select to authenticated
  using (bucket_id = 'justificantes' and ((storage.foldername(name))[1] = auth.uid()::text
         or exists (select 1 from public.personal_centro where user_id = auth.uid())));
create policy "justificantes_borrar_personal" on storage.objects for delete to authenticated
  using (bucket_id = 'justificantes' and exists (select 1 from public.personal_centro where user_id = auth.uid()));

alter table documentos add constraint documentos_ruta check (storage_path is null or storage_path ~ '^[0-9a-f-]{36}/');
