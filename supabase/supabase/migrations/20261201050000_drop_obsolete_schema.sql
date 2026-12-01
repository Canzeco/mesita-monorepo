-- MESITA-5347: drop schema nothing reads or writes any more (Pato,
-- 2026-11-30: "delete all tables and columns that are obsolete from the
-- schema and delete the actual outdated data"). Each object below has no
-- Edge Function, app or live SQL reader; its data goes with it.
--
-- a. place_codes: the place's six-digit code and staff QR. Its last reader,
--    place_code_check, went with the guest-led tab SQL (20261129230000);
--    the waiter's path reads place_waiter_codes (20261124170000).
-- b. wallet_claim_gift_code + wallet_gift_code_tries: a gift is a link only
--    since MESITA-4223; no Edge Function calls the code door, and the tries
--    table is written by nothing else.
-- c. consumers.instagram_sync_count / _day / _attempted_at: the daily sync
--    cap of 20261029110000, read and written by nothing now
--    (instagram_synced_at stays: it is live).
-- d. pay_tabs.join_token_hash: written and read by pay_tab_split and
--    pay_tab_join, both dropped in 20261129230000.
--
-- Left on purpose: place_charges (0 rows; still wired into
-- admin_reset_database and place_charges_sweep, which also runs
-- wallet_expire_outside), wallet_gifts.code_hash (wallet_send_credit still
-- takes it) and place_payment_settings' retired switches (money-state reads
-- them).

drop function if exists public.wallet_claim_gift_code(text, uuid, boolean, integer);
drop table if exists public.wallet_gift_code_tries;
drop table if exists public.place_codes;

alter table public.consumers
  drop column if exists instagram_sync_count,
  drop column if exists instagram_sync_day,
  drop column if exists instagram_sync_attempted_at;

alter table public.pay_tabs
  drop column if exists join_token_hash;
