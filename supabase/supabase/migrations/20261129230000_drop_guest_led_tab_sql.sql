-- MESITA-5239 — the guest-led tab flow's database functions go.
--
-- MESITA-5238 deleted the flow's screens and Edge Functions (Pato,
-- 2026-11-29: "Yes, delete it"). These functions were service-role only and
-- no Edge Function and no other function calls them any more. They are the
-- ones that opened, billed, split, joined and paid a tab, and the waiter's
-- charge code check.
--
-- KEPT, because live SQL or the settle cron still calls them: pay_tab_verify,
-- pay_tab_finish_signing (wallet_settle_payment), pay_tab_guest_end
-- (pay_tabs_close_guest), pay_tab_capture_failed, pay_tab_guest_settle,
-- wallet_confirm_outside, wallet_pay_credit, pay_guest_* (the waiter-led
-- flow), pay_tab_guest_remint and pay_guest_reissue_token
-- (consumer-web-get-tab), and wallet_open_outside_capped (its pgTAP file
-- builds every later check on it).

drop function if exists public.pay_tab_open(uuid, uuid, text, text, boolean, interval, timestamptz);
drop function if exists public.pay_tab_bill(text, text, boolean, integer, integer, integer, text, text, interval, timestamptz);
drop function if exists public.pay_tab_cash(text, text, integer, timestamptz);
drop function if exists public.pay_tab_change(uuid, uuid, text);
drop function if exists public.pay_tab_guest_pay(uuid, uuid, text, boolean, text, integer, integer, integer, integer, integer, integer, uuid, text, timestamptz, text, integer, text, timestamptz, interval, integer, text, boolean);
drop function if exists public.pay_tab_open_parts(uuid, uuid, integer, integer, integer, integer, integer, integer, uuid, text, integer, timestamptz, text, integer, text, timestamptz);
drop function if exists public.pay_tab_join(text, uuid, text, timestamptz);
drop function if exists public.pay_tab_split(uuid, uuid, integer, integer, text, text, timestamptz);
drop function if exists public.pay_tab_set_share(uuid, uuid, integer, timestamptz);
drop function if exists public.pay_tab_new_share(public.pay_tabs, uuid, text, integer, timestamptz);
drop function if exists public.pay_tab_reject(uuid, uuid, text, timestamptz);
drop function if exists public.pay_tab_begin_capture(uuid, uuid, text, timestamptz);
drop function if exists public.place_code_check(uuid, text);
