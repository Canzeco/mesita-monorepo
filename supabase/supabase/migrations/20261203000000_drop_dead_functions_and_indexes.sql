-- MESITA-5457 (backend refactor 1c, P-MESITA-32): delete what nothing uses.
--
-- 1. Fifteen SQL functions with no caller. Checked against the live database
--    on 2026-12-02: no other function body, trigger, cron.job command, view,
--    policy, column default or check constraint names any of them, and no
--    Edge Function or app calls them (only pgTAP tests did; those are edited
--    in this PR). place_charges_sweep is NOT dropped here: the settle cron
--    called it until this PR and calls wallet_expire_outside now, so it goes
--    in the drop PR after this deploy (MESITA-5458).
--
-- 2. Nine indexes.
--    Redundant:
--      place_waiters_pin (place_id, code) where code is not null — removing a
--        waiter nulls the code (business-web-set-waiter), so it enforces the
--        same as place_waiters_code; no live row has removed_at and a code.
--      wallet_entries_gift_idx (gift_id) — the leading column of the unique
--        wallet_entries_gift_kind_once_idx (gift_id, kind), which also covers
--        the gift foreign key.
--    Never scanned (pg_stat_user_indexes.idx_scan = 0), not unique, backing
--    no constraint or foreign key; every read of these tables filters on
--    another indexed column or reads a handful of rows:
--      guest_suspensions_at, place_open_events_gid_created_idx,
--      reservation_tickets_due_reminder_idx, social_reports_recent_idx,
--      wallet_purchases_disputed_idx, wallet_purchases_origin_idx,
--      wallet_reconcile_runs_check_idx.
--    decision: kept idx_super_admins_added_by, super_admins_user_idx and
--    wallet_purchases_basket_lead_idx. They are never scanned but each is the
--    only index on a foreign key; dropping them adds unindexed foreign keys
--    that the performance advisor flags and phase 8 would add back.
--
-- Rollback: recreate the functions from their last migrations and the indexes
-- from the definitions above.

drop function if exists public.admin_connected_places(boolean, timestamp with time zone, uuid);
drop function if exists public.admin_credit_limits(boolean);
drop function if exists public.admin_set_guest_reservation_cap(uuid, integer);
drop function if exists public.admin_set_place_credit_limit(uuid, bigint);
drop function if exists public.jsonb_fill_absent(jsonb, jsonb);
drop function if exists public.pay_guest_release(uuid, uuid, text);
drop function if exists public.pay_tab_share_tip(integer, integer, integer);
drop function if exists public.pay_ticket_norm(text);
drop function if exists public.waiter_name_required(text, uuid, timestamp with time zone);
drop function if exists public.wallet_hold_payment(uuid, uuid, integer, integer, integer, text, boolean, uuid, text, text, text, integer, timestamp with time zone);
drop function if exists public.wallet_needs_review_list(timestamp with time zone, uuid);
drop function if exists public.wallet_open_payment(uuid, text);
drop function if exists public.wallet_open_payment_pi(uuid, text);
drop function if exists public.wallet_pay_credit(uuid, uuid, integer, text, boolean, uuid, text, text);
drop function if exists public.wallet_reopen_settle(text, uuid);

drop index if exists public.place_waiters_pin;
drop index if exists public.wallet_entries_gift_idx;
drop index if exists public.guest_suspensions_at;
drop index if exists public.place_open_events_gid_created_idx;
drop index if exists public.reservation_tickets_due_reminder_idx;
drop index if exists public.social_reports_recent_idx;
drop index if exists public.wallet_purchases_disputed_idx;
drop index if exists public.wallet_purchases_origin_idx;
drop index if exists public.wallet_reconcile_runs_check_idx;
