-- MESITA-7615 — the contract step of MESITA-7602.
--
-- MESITA-7602 (#7367) deleted the Edge Functions that read and wrote the bids
-- promo's list (consumer-bid-interest-get, consumer-bid-interest-save,
-- admin-bid-interest-notify) and that deploy is live. Production held 0 rows
-- in bid_interest when this was written (checked 2026-12-21).
--
-- The only use left on main is the account close's PERSONAL list, which this
-- same PR stops. An account closed in the minutes between this migration and
-- that redeploy fails once on bid_interest_clear and succeeds on retry; the
-- table is empty, so nothing personal is left behind.

-- contract-drop-ok: #7367
drop function if exists public.bid_interest_tell(integer);
-- contract-drop-ok: #7367
drop table if exists public.bid_interest;
