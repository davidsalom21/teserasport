-- TeseraSport · Migración 006/007: abonos en vigor y vinculación de cuentas (aplicada el 13/12/2026)
create type estado_abono as enum ('activo', 'baja_solicitada', 'baja');
create type origen_abono as enum ('online', 'recepcion', 'migracion');

create table abonos (
  id uuid primary key default gen_random_uuid(),
  centro_id uuid not null references centros(id) on delete cascade,
  persona_id uuid not null references personas(id) on delete cascade,
  temporada_id uuid not null references temporadas(id),
  solicitud_id uuid references solicitudes(id) on delete set null,
  producto_id uuid not null references productos(id),
  packs text[] not null default '{}',
  bonificacion_id uuid references bonificaciones(id),
  precio numeric(8,2) not null,
  fecha_inicio date not null default current_date,
  fin_periodo date not null,
  estado estado_abono not null default 'activo',
  baja_efecto date,
  origen origen_abono not null default 'online',
  created_at timestamptz not null default now()
);
-- + índices, RLS (ver: propio o personal; escribir: personal),
-- fin_periodo(temporalidad, fecha): último día pagado (mes; trimestres sep–dic, ene–mar, abr–jul; anual hasta 31/7),
-- trigger privado.crear_abono: al pasar una solicitud de alta a 'completada' nace su abono,
-- personas.codigo_vinculacion / vinculacion_caduca,
-- vincular_cuenta(documento, código): une la cuenta con la ficha si el correo coincide o con código válido (7 días),
-- generar_codigo_vinculacion(persona): solo personal del centro,
-- privado.proteger_persona: el usuario no puede tocarse código, bloqueo, familia ni vinculación.
