-- MESITA-5915 — guest_language goes on in production, the first of the
-- remaining Genesis switches (Pato 2026-12-11, on the needs-human list:
-- "all yes", one switch at a time, guest_language first).
--
-- The phone app (MESITA-5827) and the push sender (MESITA-5826) were built
-- behind the feature flag `guest_language`. Production read
-- `feature_flags = {"bill_realtime": true}` on 2026-12-09, so it had no key and
-- was off: every guest and every push read English.
--
--   · Sets feature_flags.guest_language to the boolean true on the one
--     app_config row (the reader rule of _shared/core/flags.ts: on only for
--     the boolean true). Every other flag is left as stored.
--   · On, consumer-profile-get answers flags.guest_language true: the phone
--     app reads the guest's saved consumers.locale, else the phone's first
--     language with a catalog (en, es-MX, pt-BR), else English, and Settings
--     shows the Language row. The push sender writes each device's copy in
--     the guest's saved language, else the device's registered one, else
--     English. The bid team pushes follow the same flag.
--   · Rollback is one more migration setting the key to false. Off, the app
--     and every push read English again; a phone that cached the profile
--     keeps its last language until the profile is read again.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"guest_language": true}'::jsonb
 where id = 1
   and (feature_flags -> 'guest_language') is distinct from 'true'::jsonb;
