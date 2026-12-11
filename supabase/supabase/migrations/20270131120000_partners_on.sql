-- MESITA-6734: Referrals on. Pato, 2026-12-11: "make the setup functional in
-- the backend, not fucking opening soon", then "Yes, turn it on".
--
-- Me › Referrals, the partner codes and the commissions were built behind the
-- feature flag `genesis_partners`. Production read `feature_flags =
-- {"bids": true, "bill_realtime": true, "guest_language": true,
-- "genesis_premier_plans": true}` on 2026-12-11, so it had no key and was off:
-- every partner function answered 404 not_available and Referrals said
-- Opening soon.
--
--   · Sets feature_flags.genesis_partners to the boolean true on the one
--     app_config row (the reader rule of _shared/core/flags.ts: on only for
--     the boolean true). Every other flag is left as stored.
--   · On, a guest gets a code and connects Stripe (Connect onboarding); a
--     place's first Premier purchase takes a code for 10% off; the coded
--     purchase records the referrer's 50% and the already scheduled
--     sync-partner-transfers cron sends it to the referrer's Stripe account.
--
-- KILL SWITCH: set the key back to false (a new migration), or
-- select cron.unschedule('sync-partner-transfers'); (docs/referrals/commission.md).

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"genesis_partners": true}'::jsonb
 where id = 1
   and (feature_flags -> 'genesis_partners') is distinct from 'true'::jsonb;
