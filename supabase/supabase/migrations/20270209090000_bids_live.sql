-- MESITA-7601 — Bids go live (Pato 2026-12-21: "return bids system",
-- "yes, both for the mvp"). Undoes 20270201090000_bids_off.sql.
--
--   · Sets feature_flags.bids to the boolean true on the one app_config row
--     (the reader rule of _shared/core/flags.ts: on only for the boolean
--     true). Every other flag is left as stored. Nothing else changes.
--   · On, the bid functions answer, Business shows Bids, the phone's Pay tab
--     draws the Bid Credits tile, and the cron job push-bids calls out while
--     a bid is live.
--   · A place still takes a bid only when it is active, its Stripe account is
--     charging and its Payments › Bids switch is on; the flag changes none of
--     that. Mesita's 10% follows money_config.collect_fee, untouched here.
--   · Rollback: a migration setting it to false, or Admin › Flags. Off,
--     every bid function answers 404 again, except consumer-bid-cancel.
--
-- Safe on live data and idempotent: one row, one key. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": true}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'true'::jsonb;
