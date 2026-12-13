-- MESITA-5915 — realtime goes on in production, the third of the four
-- remaining Genesis switches (Pato 2026-12-11, on the needs-human list:
-- "all yes", one switch at a time; guest_language went first in
-- 20270130124700_guest_language_on.sql, business_language second in
-- 20270131230000_business_language_on.sql).
--
-- Live updates on the guest's, the place's and the feed's topics (Spec L1)
-- were built behind the feature flag `realtime`. Production had no key, so
-- it was off: nothing was published and every screen ran on its timed reads.
-- MESITA-5936 (the phone holds only what is on screen) landed first.
--
--   · Sets feature_flags.realtime to the boolean true on the one app_config
--     row (the reader rule of _shared/core/flags.ts and
--     internal.realtime_flag_on(): on only for the boolean true). Every other
--     flag is left as stored; bill_realtime is its own switch, already on.
--   · On, publishToUser and publishToPlace send to `user:<id>` and
--     `place:<id>`; the balance, purchase, notification-badge and feed
--     triggers send through realtime.send; consumer-profile-get answers
--     flags.realtime true, so the phone opens the guest's one channel while
--     in front (and `feed:all` while a Social feed is on screen);
--     business-identity-get answers it to web-business (PlaceLive) and the
--     phone's Business side (useLivePlace on Monitor lists and Customers).
--   · Nothing can fail a write: realtime.send catches every error as a
--     warning (a missing daily partition of realtime.messages drops the
--     message), and publish() in _shared/core/realtime.ts returns false on
--     any failure. Every listening screen keeps a timed read.
--   · Rollback is one more migration setting the key to false. Off, the
--     senders send nothing again and the apps open no channel on their next
--     profile or identity read.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"realtime": true}'::jsonb
 where id = 1
   and (feature_flags -> 'realtime') is distinct from 'true'::jsonb;
