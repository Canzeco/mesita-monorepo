-- MESITA-6875: Bids go back on in production (Pato 2026-12-13: bids are core
-- for the MVP). Undoes 20270201090000_bids_off.sql.
--
--   · Sets feature_flags.bids to the boolean true on the one app_config row;
--     every other flag is left as stored.
--   · On, every bid function answers again, Business shows its Bids row,
--     /bids and /past-bids and the Payments › Bids switch, and push-bids
--     reaches the places' teams.
--   · The guest's Coming soon screens are gone in the same PR: Bid Credits
--     opens the bid flow on the phone and the app's download page on the web.
--
-- Safe on live data and idempotent: one row, one key. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": true}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'true'::jsonb;
