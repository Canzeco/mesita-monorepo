-- MESITA-8235: Bid Credits leave the MVP (Pato 2027-01-02: "give me
-- instructions to remove bids"). Undoes 20270209090000_bids_live.sql.
--
--   · Sets feature_flags.bids to the boolean false on the one app_config row;
--     every other flag is left as stored. No schema change, no row deleted.
--   · Off, Send, Change card, Accept and Not now answer 404 `not_available`.
--     consumer-bid-cancel, the expire-bids cron and the settle cron never read
--     the flag, so a live bid can be taken back or expires, and a won bid's
--     bonus, refund and dispute go on as before.
--   · A guest or a place that has past bids still reads them.
--   · Production held no bid at all when this was written (read 2027-01-02).
--   · Back on: a migration setting it to true, with the client switches listed
--     in docs/future/bids.md.
--
-- Safe on live data and idempotent: one row, one key.

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"bids": false}'::jsonb
 where id = 1
   and (feature_flags -> 'bids') is distinct from 'false'::jsonb;
