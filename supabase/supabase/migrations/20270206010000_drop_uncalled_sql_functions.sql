-- MESITA-7331 — three SQL functions nothing calls. A live dependency query
-- (functions, policies, checks, cron, triggers, defaults) and a repo grep
-- (Edge Functions, render, apps, packages, scripts) find no caller.
--
-- wallet_open_outside_capped: the capped outside-bill start of 2026-11; no
-- Edge Function or app has called it on main since the pay flow moved
-- (20270130123700 already said so). wallet_open_outside stays: the pgTAP
-- test of the live wallet_expire_outside sweep opens its bills with it.
-- wallet_dispute_held: a wrapper over internal.commerce_account_dispute_held,
-- which stays (wallet_dispute_hold_open and _close read it).
-- consumer_push_reservation_event: the switch helper of the reservation-only
-- push claim dropped in MESITA-7273.

-- contract-drop-ok: unused no Edge Function, app or SQL object calls it (MESITA-7331)
drop function if exists public.wallet_open_outside_capped(uuid, uuid, integer, integer, text, boolean, uuid, text, text, timestamptz, integer);
-- contract-drop-ok: unused no Edge Function, app or SQL object calls it (MESITA-7331)
drop function if exists public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz);
-- contract-drop-ok: unused no Edge Function, app or SQL object calls it (MESITA-7331)
drop function if exists public.consumer_push_reservation_event(text);
