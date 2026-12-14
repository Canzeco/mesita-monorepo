-- MESITA-6887: Bids go off again (Pato 2026-12-13, the same night
-- 20270201100000_bids_on.sql turned them on: "move bid credits as soon
-- again … Hide bids for the moment").
--
--   · Sets feature_flags.bids to the boolean false on the one app_config row;
--     every other flag is left as stored. Undoes 20270201100000_bids_on.sql.
--   · Off, every bid function answers 404 `not_available` except
--     consumer-bid-cancel; Business shows no Bids anywhere.
--   · Guests keep Bid Credits marked Coming soon; a tap opens the How it
--     works modal, which reads no server.
--   · Admin › Flags can turn it on again, with the client switches listed in
--     docs/bids/README.md.
--
-- Safe on live data and idempotent: one row, one key. No schema change.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": false}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'false'::jsonb;
