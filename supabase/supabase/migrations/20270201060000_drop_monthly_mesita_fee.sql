-- MESITA-6815 — the retired monthly Mesita fee bill goes from the schema.
--
-- MESITA-6768 (20270201050000_mesita_fee_at_the_charge.sql, PR #6631) took
-- every Mesita fee at the charge, unscheduled the `charge-bid-fees` job and
-- retired the EFs that read these objects, keeping the schema under the
-- contract-drops rule (MESITA-5427) until that deploy was live. It is: this
-- is the contract drop.
--
-- Production held 0 rows in all four tables (read 2026-12-13), so no history
-- is exported. No other function, view, policy or cron job reads them.
--
-- Dropped:
--   tables    place_bid_fee_lines, place_fee_payment_lines (both reference
--             place_bid_fee_charges, so they go first), place_bid_fee_charges,
--             place_fee_cards
--   functions place_bid_fee_statement_open, place_bid_fee_due,
--             place_bid_fee_summary, place_bid_fee_owed,
--             place_fee_payment_owed, place_fee_purchase_billable,
--             place_fee_payment_billable, mesita_fee_since
--
-- ROLLBACK: re-create the tables and functions from
-- 20270130150000_bid_fee_monthly_charge.sql and
-- 20270131220100_mesita_fee_five_percent.sql (they were empty).

drop function if exists public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer);
drop function if exists public.place_bid_fee_due(boolean, timestamptz);
drop function if exists public.place_bid_fee_summary(uuid, boolean);
drop function if exists public.place_bid_fee_owed(public.wallet_purchases);
drop function if exists public.place_fee_payment_owed(public.wallet_payments);
drop function if exists public.place_fee_purchase_billable(public.wallet_purchases);
drop function if exists public.place_fee_payment_billable(public.wallet_payments);
drop function if exists public.mesita_fee_since();

drop table if exists public.place_bid_fee_lines;
drop table if exists public.place_fee_payment_lines;
drop table if exists public.place_bid_fee_charges;
drop table if exists public.place_fee_cards;
