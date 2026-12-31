-- 039 Consentimientos (como la tableta de DeporVision) y autorización del gimnasio para 14 y 15 años.
-- Cada respuesta se guarda como un registro nuevo (no se borra ni se cambia): quién, cuándo, con qué texto
-- y, si hay, la firma dibujada. El estado actual de cada permiso es el último registro de su tipo.

create table if not exists consentimientos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id),
  persona_id uuid not null references personas(id) on delete cascade,
  tipo text not null check (tipo in ('inscripcion', 'interoperabilidad', 'imagen', 'comunicaciones', 'autorizacion_gimnasio')),
  valor boolean not null,
  version text not null,
  texto text not null,
  via text not null default 'online' check (via in ('online', 'recepcion')),
  otorgado_por uuid,
  firmante_nombre text,
  firmante_documento text,
  firmante_relacion text,
  firma text check (firma is null or (firma like 'data:image/png;base64,%' and length(firma) < 400000)),
  solicitud_id uuid references solicitudes(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists consentimientos_persona on consentimientos (persona_id, tipo, created_at desc);

alter table consentimientos enable row level security;
create policy ver on consentimientos for select to authenticated
  using (privado.es_mi_persona(persona_id) or privado.es_personal(centro_id));
create policy anadir on consentimientos for insert to authenticated
  with check (privado.es_mi_persona(persona_id) or privado.es_personal(centro_id));
-- Sin update ni delete: el historial no se toca

create or replace function privado.sellar_consentimiento() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.centro_id := (select centro_id from personas where id = new.persona_id);
  new.otorgado_por := auth.uid();
  new.created_at := now();
  new.via := case when privado.es_personal(new.centro_id) and new.via = 'recepcion' then 'recepcion' else 'online' end;
  if new.tipo = 'autorizacion_gimnasio' and new.valor then
    if coalesce(trim(new.firmante_nombre), '') = '' or coalesce(trim(new.firmante_documento), '') = '' or new.firma is null then
      raise exception 'La autorización necesita el nombre, el DNI y la firma de la madre, el padre o el tutor';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sellar_consentimiento on consentimientos;
create trigger sellar_consentimiento before insert on consentimientos for each row execute function privado.sellar_consentimiento();

-- ¿Tiene ahora el permiso? (último registro de ese tipo)
create or replace function privado.tiene_consentimiento(p_persona uuid, p_tipo text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select valor from consentimientos where persona_id = p_persona and tipo = p_tipo order by created_at desc limit 1), false);
$$;

-- Gimnasio: desde los 14 años (Normativa General 2021, art. 17.1). Con 14 y 15, autorización firmada.
update servicios set edad_minima = 14 where codigo = 'gimnasio';

do $$ declare d text; begin
  d := pg_get_functiondef('privado.validar_solicitud'::regproc);
  d := replace(d, $x$select * into imp from privado.importe_inicial(new.precio, pr.temporalidad, v_inicio, new.tipo, new.dos_plazos, pr.temporada_id);$x$,
  $x$if (pr.tipo = 'todo_incluido' or 'gimnasio' = any(pr.usos_libres)) and pe.fecha_nacimiento is not null then
        if extract(year from age(v_inicio, pe.fecha_nacimiento)) < 14 then
          raise exception 'Para el gimnasio hay que tener al menos 14 años';
        end if;
        if extract(year from age(v_inicio, pe.fecha_nacimiento)) < 16 and new.estado = 'enviada' and not staff
           and not privado.tiene_consentimiento(pe.id, 'autorizacion_gimnasio') then
          raise exception 'Con 14 y 15 años hace falta la autorización firmada de la madre, el padre o el tutor para el gimnasio';
        end if;
      end if;
      select * into imp from privado.importe_inicial(new.precio, pr.temporalidad, v_inicio, new.tipo, new.dos_plazos, pr.temporada_id);$x$);
  if d not like '%autorización firmada de la madre%' then raise exception 'validar_solicitud no cambiado'; end if;
  execute d;
end $$;
