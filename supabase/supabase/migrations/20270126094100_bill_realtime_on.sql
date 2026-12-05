-- MESITA-5824 — Pay Bill no longer polls: Realtime is switched on for every
-- bill.
--
-- MESITA-5740 gave each bill its public topic bill:<channel_key>, and
-- MESITA-5780 (guest) and MESITA-5812 (waiter) taught both screens to listen
-- on it, all behind the feature flag `bill_realtime`. This PR takes the fast
-- loops out of both screens and retires the old typing door Edge Function:
-- from now on the waiter's digits reach the guest only over the topic, and
-- every other change arrives as a topic ping or at the next 5 s read. So the
-- flag goes on with the code that depends on it, in the same merge.
--
--   · Sets feature_flags.bill_realtime to the boolean true on the one
--     app_config row (the reader rule of _shared/core/flags.ts and
--     internal.bill_realtime_on(): on only for the boolean true). Every other
--     flag is left as stored.
--   · The flag stays a flag: Admin › Flags can turn it off again, and that is
--     the rollback. Off, both screens still work on their 5 s read.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bill_realtime": true}'::jsonb
 where id = 1
   and (feature_flags -> 'bill_realtime') is distinct from 'true'::jsonb;
