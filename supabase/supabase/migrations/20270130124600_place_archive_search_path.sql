-- MESITA-6637: place_archive (20270130124300) set search_path to 'public'
-- only. Every other SECURITY DEFINER function uses pg_catalog, public,
-- pg_temp, which pins pg_temp last so the temp schema is never searched first
-- for tables. Hardening only: execute stays service_role only; no body change.

alter function public.place_archive(uuid) set search_path = pg_catalog, public, pg_temp;
