-- TeseraSport · Migración 005: control de avisos por correo.
-- Columnas aviso_estado / aviso_at y el trigger validar_solicitud deja pasar al servidor (service_role)
-- y protege esas columnas frente a los usuarios. Texto completo aplicado en Supabase el 13/12/2026.
alter table solicitudes add column aviso_estado estado_solicitud, add column aviso_at timestamptz;
