-- MESITA-6574 — Bids go on in production (Pato 2026-12-10: "turn bids on").
--
-- Bid Credits was built behind the feature flag `bids`: the backend
-- (MESITA-6542), the guest's phone screens (6543), Business › Bids (6544),
-- the team's three pushes (6545) and the place screen's button (6568). Read
-- in production before this ran: bid_config is start 100%, floor 20%, 2
-- points a minute, at most 10 places; the flag had no key, so it was off.
--
--   · Sets feature_flags.bids to the boolean true on the one app_config row
--     (the reader rule of _shared/core/flags.ts: on only for the boolean
--     true). Every other flag is left as stored.
--   · On, the bid functions answer, Business shows Bids, the place read
--     answers `bids` for a place whose own switch is on, and the cron job
--     push-bids calls out while a bid is live.
--   · A place still takes a bid only when it is active, in pesos, its
--     Payments › Bids switch is on and its Stripe account is charging; the
--     flag changes none of that.
--   · The flag stays a flag: Admin › Flags can turn it off again, and that is
--     the rollback (or a migration setting it to false). Off, every bid
--     function answers 404 again, except cancel.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": true}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'true'::jsonb;
