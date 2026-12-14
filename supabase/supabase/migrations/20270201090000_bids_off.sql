-- MESITA-6839 / MESITA-6841: Bids go off in production (Pato 2026-12-13:
-- Bids are not live at launch; guests see Bid Credits as Coming soon,
-- places see no Bids).
--
--   · Sets feature_flags.bids to the boolean false on the one app_config row;
--     every other flag is left as stored. Undoes 20270130124400_bids_on.sql.
--   · Off, every bid function answers 404 `not_available` except
--     consumer-bid-cancel, so a guest can still take a live bid back;
--     Business drops its Bids row, /bids and /past-bids and the
--     Payments › Bids switch; push-bids calls out to no one.
--   · The guest's Coming soon screen reads no server (BIDS_SOON on the
--     phone, PlaceActions.bidsSoon on the web), so it shows either way.
--   · Admin › Flags can turn it on again, with the client switches listed in
--     docs/bids/README.md.
--
-- Safe on live data and idempotent: one row, one key. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": false}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'false'::jsonb;
