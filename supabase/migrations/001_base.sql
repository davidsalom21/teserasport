-- TeseraSport · Migración 001: base (centros, temporadas, personas, catálogo, bonificaciones, solicitudes)
-- Todas las tablas llevan centro_id y RLS activada.

create extension if not exists pgcrypto;

-- ───────────── Centros y personal ─────────────
create table centros (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create type rol_personal as enum ('recepcion', 'coordinacion', 'admin');

create table personal_centro (
  user_id uuid not null references auth.users(id) on delete cascade,
  centro_id uuid not null references centros(id) on delete cascade,
  rol rol_personal not null,
  created_at timestamptz not null default now(),
  primary key (user_id, centro_id)
);

-- ¿El usuario conectado trabaja en este centro?
create or replace function es_personal(p_centro uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from personal_centro where user_id = auth.uid() and centro_id = p_centro);
$$;

create or replace function es_admin(p_centro uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from personal_centro where user_id = auth.uid() and centro_id = p_centro and rol in ('coordinacion','admin'));
$$;

-- ───────────── Temporadas ─────────────
create table temporadas (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  nombre text not null,                 -- '2026-2027'
  inicio date not null,                 -- 1 de septiembre
  fin date not null,                    -- 31 de julio
  activa boolean not null default false,
  unique (centro_id, nombre)
);

-- ───────────── Personas (usuarios de la instalación) ─────────────
create table familias (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  created_at timestamptz not null default now()
);

create type tipo_documento as enum ('nif', 'nie', 'pasaporte');

create table personas (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,  -- cuenta para la app (opcional)
  codigo integer,                                                   -- número de usuario del centro
  tipo_documento tipo_documento,
  documento text,
  nombre text not null,
  apellido1 text not null,
  apellido2 text,
  fecha_nacimiento date,
  sexo text check (sexo in ('mujer','hombre','otro')),
  email text,
  telefono text,
  telefono2 text,
  via text, tipo_via text, numero text, piso text, puerta text,
  codigo_postal text, municipio text,
  foto_path text,
  familia_id uuid references familias(id) on delete set null,
  cabeza_familia boolean not null default false,
  emancipado boolean not null default false,
  -- responsable (menores)
  resp_nombre text, resp_apellidos text, resp_documento text, resp_telefono text, resp_email text,
  rgpd_aceptado_at timestamptz,
  bloqueado boolean not null default false,
  observaciones text,
  created_at timestamptz not null default now(),
  unique (centro_id, codigo),
  unique (centro_id, documento)
);
create index on personas (auth_user_id);

-- ───────────── Catálogo ─────────────
create type tipo_servicio as enum ('uso_libre', 'actividad');

create table servicios (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  codigo text not null,              -- piscina, gimnasio, balneario, spinning, sala, box
  nombre text not null,
  tipo tipo_servicio not null,
  edad_minima integer,
  unique (centro_id, codigo)
);

create type temporalidad as enum ('mensual', 'trimestral', 'anual');
create type tipo_producto as enum ('abono', 'pack', 'combinado', 'todo_incluido');
create type modalidad as enum ('general', 'matinal', 'fin_semana', 'familiar_2', 'familiar_3');

-- Cada fila es un precio contratable.
--  abono:          uso libre (piscina + opciones)
--  pack:           1, 2 o 3 packs de actividades sin abono
--  combinado:      abono + N packs (precio oficial de tabla)
--  todo_incluido:  todo
create table productos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  temporada_id uuid not null references temporadas(id) on delete cascade,
  tipo tipo_producto not null,
  temporalidad temporalidad not null,
  modalidad modalidad not null default 'general',
  usos_libres text[] not null default '{}',   -- {piscina,gimnasio,balneario}
  num_packs integer not null default 0 check (num_packs between 0 and 3),
  nombre text not null,
  precio numeric(8,2) not null check (precio >= 0),
  activo boolean not null default true
);
create unique index productos_unico on productos
  (temporada_id, tipo, temporalidad, modalidad, usos_libres, num_packs);

create type base_bonificacion as enum ('piscina', 'total');

create table bonificaciones (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  temporada_id uuid not null references temporadas(id) on delete cascade,
  codigo text not null,
  nombre text not null,
  porcentaje numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 100),
  base base_bonificacion not null default 'piscina',
  temporalidades temporalidad[] not null default '{mensual,trimestral,anual}',
  documento_requerido text,                    -- qué hay que presentar
  renovar_documento boolean not null default false, -- hay que presentarlo en cada renovación
  activa boolean not null default true,
  unique (temporada_id, codigo)
);

-- Precio final de un producto con (o sin) bonificación.
-- Las bonificaciones "sobre piscina" restan el % del abono de solo piscina
-- de la misma temporada y temporalidad. Solo valen con modalidad general.
create or replace function precio_final(p_producto uuid, p_bonificacion uuid default null)
returns numeric language plpgsql stable set search_path = public as $$
declare
  pr productos%rowtype;
  bo bonificaciones%rowtype;
  base numeric;
begin
  select * into pr from productos where id = p_producto;
  if not found then raise exception 'Producto no encontrado'; end if;
  if p_bonificacion is null then return pr.precio; end if;

  select * into bo from bonificaciones where id = p_bonificacion;
  if not found or not bo.activa then raise exception 'Bonificación no válida'; end if;
  if bo.temporada_id <> pr.temporada_id then raise exception 'La bonificación es de otra temporada'; end if;
  if pr.modalidad <> 'general' then raise exception 'Esta tarifa no admite bonificaciones'; end if;
  if pr.tipo not in ('abono','combinado') then raise exception 'Solo se bonifican abonos'; end if;
  if not (pr.temporalidad = any (bo.temporalidades)) then
    raise exception 'La bonificación % no existe en %', bo.nombre, pr.temporalidad;
  end if;

  if bo.base = 'total' then
    base := pr.precio;
  else
    select precio into base from productos
     where temporada_id = pr.temporada_id and tipo = 'abono' and modalidad = 'general'
       and temporalidad = pr.temporalidad and usos_libres = '{piscina}' and activo;
    if base is null then raise exception 'Falta el abono de solo piscina'; end if;
  end if;

  return round(pr.precio - base * bo.porcentaje / 100, 2);
end $$;

-- ───────────── Solicitudes y documentos ─────────────
create type tipo_solicitud as enum ('alta', 'renovacion', 'cambio', 'baja');
create type estado_solicitud as enum ('borrador', 'enviada', 'en_revision', 'requiere_correccion', 'aprobada', 'rechazada', 'completada');

create table solicitudes (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  persona_id uuid not null references personas(id) on delete cascade,
  tipo tipo_solicitud not null,
  producto_id uuid references productos(id),
  packs text[] not null default '{}',          -- {spinning,box}
  bonificacion_id uuid references bonificaciones(id),
  precio numeric(8,2),
  estado estado_solicitud not null default 'borrador',
  motivo_correccion text,
  revisada_por uuid references auth.users(id),
  revisada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on solicitudes (centro_id, estado);

create type estado_documento as enum ('pendiente', 'validado', 'rechazado');

create table documentos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  persona_id uuid not null references personas(id) on delete cascade,
  solicitud_id uuid references solicitudes(id) on delete set null,
  tipo text not null,                 -- 'certificado_discapacidad', 'paro', ...
  storage_path text,                  -- se vacía al borrar el archivo tras validarlo
  estado estado_documento not null default 'pendiente',
  validado_por uuid references auth.users(id),
  validado_at timestamptz,
  archivo_borrado_at timestamptz,
  created_at timestamptz not null default now()
);

-- ───────────── RLS ─────────────
alter table centros enable row level security;
alter table personal_centro enable row level security;
alter table temporadas enable row level security;
alter table familias enable row level security;
alter table personas enable row level security;
alter table servicios enable row level security;
alter table productos enable row level security;
alter table bonificaciones enable row level security;
alter table solicitudes enable row level security;
alter table documentos enable row level security;

-- Catálogo público (lectura para todos; escritura solo coordinación/admin)
create policy lectura_publica on centros for select using (true);
create policy lectura_publica on temporadas for select using (true);
create policy lectura_publica on servicios for select using (true);
create policy lectura_publica on productos for select using (activo or es_personal(centro_id));
create policy lectura_publica on bonificaciones for select using (activa or es_personal(centro_id));
create policy gestion_admin on temporadas for all using (es_admin(centro_id)) with check (es_admin(centro_id));
create policy gestion_admin on servicios for all using (es_admin(centro_id)) with check (es_admin(centro_id));
create policy gestion_admin on productos for all using (es_admin(centro_id)) with check (es_admin(centro_id));
create policy gestion_admin on bonificaciones for all using (es_admin(centro_id)) with check (es_admin(centro_id));

-- Personal
create policy ver_propio on personal_centro for select using (user_id = auth.uid() or es_admin(centro_id));
create policy gestion_admin on personal_centro for all using (es_admin(centro_id)) with check (es_admin(centro_id));

-- Personas: cada uno la suya; el personal, todas las de su centro
create policy propia on personas for select using (auth_user_id = auth.uid() or es_personal(centro_id));
create policy alta_propia on personas for insert with check (auth_user_id = auth.uid() or es_personal(centro_id));
create policy editar on personas for update using (auth_user_id = auth.uid() or es_personal(centro_id))
  with check (auth_user_id = auth.uid() or es_personal(centro_id));

create policy personal on familias for all using (es_personal(centro_id)) with check (es_personal(centro_id));

-- Solicitudes y documentos: de mis personas, o personal del centro
create or replace function es_mi_persona(p_persona uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from personas where id = p_persona and auth_user_id = auth.uid());
$$;

create policy ver on solicitudes for select using (es_mi_persona(persona_id) or es_personal(centro_id));
create policy crear on solicitudes for insert with check (es_mi_persona(persona_id) or es_personal(centro_id));
create policy editar on solicitudes for update
  using (es_personal(centro_id) or (es_mi_persona(persona_id) and estado in ('borrador','requiere_correccion')))
  with check (es_personal(centro_id) or (es_mi_persona(persona_id) and estado in ('borrador','enviada','requiere_correccion')));

create policy ver on documentos for select using (es_mi_persona(persona_id) or es_personal(centro_id));
create policy subir on documentos for insert with check (es_mi_persona(persona_id) or es_personal(centro_id));
create policy validar on documentos for update using (es_personal(centro_id)) with check (es_personal(centro_id));

