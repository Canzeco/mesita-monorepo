-- MESITA-6793 — saved locations go for good, step 2 of 2. Step 1 (MESITA-6578,
-- #6599) retired consumer-saved-locations-list and consumer-location-save and
-- took every Edge Function off public.saved_locations; that deploy is live.
-- Now the schema follows:
--
--   1. The daily pg_cron job expire-saved-location-names is unscheduled.
--   2. public.saved_location_names_expire(), the 30-day expiry it ran, drops.
--   3. public.saved_locations drops (its triggers saved_locations_cap and
--      saved_locations_set_updated_at go with it), then
--      internal.saved_locations_cap(), the cap trigger's function.
--
-- Cloud before: 0 rows in public.saved_locations (counted 2026-12-12); no
-- foreign key or view points at it. The guard below refuses to drop a row.
-- Rollback: re-run 20261028234500_saved_locations.sql (with the function
-- renamed as in 20261204200000) and 20270126100100_saved_locations_cap_trigger.sql.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

do $guard$ begin
  if to_regclass('public.saved_locations') is not null
     and exists (select 1 from public.saved_locations) then
    raise exception 'public.saved_locations holds rows; refusing to drop it';
  end if;
end $guard$;

-- 1
select cron.unschedule('expire-saved-location-names')
where exists (select 1 from cron.job where jobname = 'expire-saved-location-names');

-- 2
-- contract-drop-ok: #6599
drop function if exists public.saved_location_names_expire();

-- 3
-- contract-drop-ok: #6599
drop table if exists public.saved_locations;

-- contract-drop-ok: #6599
drop function if exists internal.saved_locations_cap();
