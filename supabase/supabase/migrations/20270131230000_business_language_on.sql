-- MESITA-5915 — business_language goes on in production, the second of the
-- remaining Genesis switches (Pato 2026-12-11, on the needs-human list:
-- "all yes", one switch at a time; guest_language went first in
-- 20270130124700_guest_language_on.sql).
--
-- The Business Console (MESITA-5825) and the phone app's Business side were
-- built behind the feature flag `business_language`. Production had no key,
-- so it was off: every owner read English and Account had no Language row.
--
--   · Sets feature_flags.business_language to the boolean true on the one
--     app_config row (the reader rule of _shared/core/flags.ts: on only for
--     the boolean true). Every other flag is left as stored.
--   · On, business-identity-get answers flags.business_language true: the
--     console reads the owner's saved choice (cookie mesita_business_lang),
--     else the browser's first language with a catalog (en, es-MX, pt-BR),
--     else English, and Account shows the Language row. The phone's Business
--     side reads the app's active language (the guest's consumers.locale,
--     else the phone's) and its Account shows the same Language row.
--   · Rollback is one more migration setting the key to false. Off, the
--     console and the phone's Business side read English again on the next
--     identity read; a saved cookie stays and is used again if it goes back on.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"business_language": true}'::jsonb
 where id = 1
   and (feature_flags -> 'business_language') is distinct from 'true'::jsonb;
