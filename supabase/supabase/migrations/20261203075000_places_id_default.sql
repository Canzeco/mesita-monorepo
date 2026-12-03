-- MESITA-5496 hotfix: places.id had no default (its id used to come from the
-- place_profiles insert, MESITA-5494 moved Create onto places). A create that
-- names no id (save-place.ts, seed.sql) needs Postgres to pick one.
alter table public.places alter column id set default gen_random_uuid();
