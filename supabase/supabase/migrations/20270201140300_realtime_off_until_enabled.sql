-- MESITA-6820 — realtime goes back off until Realtime is enabled for the
-- Supabase project (Doctor 2026-12-13, check 6.4).
--
-- 20270201020000_realtime_on.sql (MESITA-5915) set feature_flags.realtime to
-- true, but the project refuses every channel join with
-- "RealtimeDisabledForTenant: Realtime disabled for this tenant": about 2,300
-- refused joins a day, and no screen gets a live update. Every screen already
-- runs on its timed reads, so turning the flag off loses nothing that works
-- today and stops every guest and place session opening a channel that fails.
--
--   · Sets feature_flags.realtime to the boolean false on the one app_config
--     row: the rollback the realtime_on migration names. Off, publishToUser,
--     publishToPlace and the database triggers send nothing, and the apps open
--     no guest, place or feed channel on their next profile or identity read.
--   · bill_realtime is its own switch and is left as stored.
--   · To turn it on again: enable Realtime in Supabase › Project Settings ›
--     Realtime, then follow docs/realtime/overview.md › Turning the
--     `realtime` flag on, ending in one more migration setting it to true.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"realtime": false}'::jsonb
 where id = 1
   and (feature_flags -> 'realtime') is distinct from 'false'::jsonb;
