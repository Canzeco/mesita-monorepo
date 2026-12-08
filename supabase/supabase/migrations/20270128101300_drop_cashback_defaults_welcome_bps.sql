-- MESITA-6208 (Super Audit D01) — cashback_defaults.welcome_bps leaves.
--
-- The Welcome rate has held 0 since MESITA-5124 (a CHECK allowed only 0);
-- the Welcome offer is the Welcome voucher (welcome_bonus_bps). MESITA-6195
-- (20270126100900) dropped the place_cashback_settings copy; this drops the
-- package's copy and its CHECK. #6054 (MESITA-6198) removed the last Edge
-- Function read and write of the column. No SQL function or view names it:
-- place_cashback_rates answers a constant 0 under the welcome_bps output
-- name, which stays because the place screens parse it.
--
-- Rollback: alter table public.cashback_defaults add column welcome_bps
-- integer not null default 0 constraint cashback_defaults_welcome_bps_check
-- check (welcome_bps = 0);

alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_welcome_bps_check;
-- contract-drop-ok: #6054
alter table public.cashback_defaults drop column if exists welcome_bps;
