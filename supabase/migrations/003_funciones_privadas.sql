-- TeseraSport · Migración 003: saca las funciones de permisos de la API pública
create schema if not exists privado;
grant usage on schema privado to anon, authenticated;
alter function public.es_personal(uuid) set schema privado;
alter function public.es_admin(uuid) set schema privado;
alter function public.es_mi_persona(uuid) set schema privado;
