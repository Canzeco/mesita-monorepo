-- MESITA-6647 (parent MESITA-6645) — The new money model's fee rates.
--
-- Pato, 2026-12-10: bills and vouchers carry a 0% Mesita fee; a bid carries
-- 10% of what the guest paid. The restaurant is the merchant of record and
-- pays Stripe's fee on every charge (already so: direct charges on the
-- place's account, fees.payer = account, money_config.collect_fee off).
-- Mesita's 10% on a bid is owed, not taken at the charge: the row keeps
-- fee_collected = 'invoice', and MESITA-6648 charges it monthly.
--
--   1. cashback_defaults: the voucher fee 500 → 0, its default and its lock
--      (cashback_defaults_fee_locked_check, MESITA-6354) with it. Signed
--      credit lines keep the fee they recorded; nothing reads it for a price
--      (fee.ts placeFeeBps answers the constant).
--   2. wallet_bid_accept_open: re-created from 20270130061537 with one
--      change, the fee: 10% of the price (fee.ts MESITA_FEE_BPS_BID).
--
-- Revert: in a forward migration, set the three columns back to 500 with
-- the 500 check, and re-run wallet_bid_accept_open of
-- 20270130061537_bid_place_side_release.sql.

-- ━━━ 1. The voucher fee is 0 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.cashback_defaults drop constraint if exists cashback_defaults_fee_locked_check;
update public.cashback_defaults
   set voucher_fee_min_bps = 0, voucher_fee_bps = 0, voucher_fee_max_bps = 0
 where voucher_fee_min_bps <> 0 or voucher_fee_bps <> 0 or voucher_fee_max_bps <> 0;
alter table public.cashback_defaults alter column voucher_fee_min_bps set default 0;
alter table public.cashback_defaults alter column voucher_fee_bps set default 0;
alter table public.cashback_defaults alter column voucher_fee_max_bps set default 0;
alter table public.cashback_defaults add constraint cashback_defaults_fee_locked_check
  check (voucher_fee_min_bps = 0 and voucher_fee_bps = 0 and voucher_fee_max_bps = 0);

-- ━━━ 2. A bid's fee is 10% ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.wallet_bid_accept_open(p_bid_id uuid, p_place_id uuid, p_stripe_account_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_bps integer;
  v_bonus integer;
  v_fee integer;
  v_open jsonb;
  v_purchase uuid;
  v_request uuid;
begin
  if p_stripe_account_id is null or p_stripe_account_id !~ '^acct_' then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if not found or not exists (select 1 from public.wallet_bid_places where bid_id = p_bid_id and place_id = p_place_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status in ('accepting', 'accepted') then
    if v.accepted_place_id = p_place_id then
      return jsonb_build_object('ok', true, 'replay', true, 'status', v.status, 'purchase_id', v.purchase_id,
                                'bonus_bps', v.accepted_bonus_bps, 'bonus_cents', v.bonus_cents,
                                'amount_cents', v.amount_cents, 'currency', v.currency, 'consumer_id', v.consumer_id,
                                'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken');
  end if;
  if v.status = 'live' and v.expires_at <= v_now then
    update public.wallet_bids set status = 'expired', ended_at = v_now, updated_at = v_now where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', v.status);
  end if;
  if v.consumer_id is null then
    return jsonb_build_object('ok', false, 'code', 'cancelled');
  end if;
  if not exists (select 1 from public.places where id = p_place_id and status = 'active' and lower(currency) = v.currency) then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch');
  end if;
  -- MESITA-6588: the place's closure and voucher switches, read under the
  -- bid's lock before any purchase opens: a closed place, one whose vouchers
  -- Mesita stopped, or one whose owner switched card payments off cannot
  -- accept (no guest card is charged for credit there). The place's purchase
  -- lock first, the one admin_close_place takes before it writes closed_at
  -- (wallet_open_purchase takes it again below; it is re-entrant): a close in
  -- flight commits before this read, so the read sees it.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  if not exists (
    select 1 from public.places p
      left join public.place_settings s on s.place_id = p.id
     where p.id = p_place_id and p.closed_at is null
       and not coalesce(s.admin_vouchers_off, false)
       and coalesce(s.stripe_payments, true)) then
    return jsonb_build_object('ok', false, 'code', 'place_off');
  end if;

  v_bps := public.wallet_bid_bonus_bps(v.created_at, v.start_bps, v.floor_bps, v.decay_bps_per_min, v_now);
  -- The bonus in whole pesos, rounded down (Pato's mockup: MX$1,000 at
  -- 70.42% gives MX$704).
  v_bonus := (floor(v.amount_cents::numeric * v_bps / 10000 / 100) * 100)::integer;
  -- Mesita's 10% of the price, a bid's rule (fee.ts MESITA_FEE_BPS_BID).
  -- Owed, not taken at the charge (MESITA-6645): the row stays 'invoice'.
  v_fee := floor(v.amount_cents::numeric * 1000 / 10000)::integer;

  -- MESITA-6591: the first Accept's purchase carries the bid's id as its
  -- request_id, as before. A bid back to live after a place-side refusal
  -- (wallet_bid_accept_release) already has that row, failed: the next
  -- Accept, by this place or another, opens a fresh row under a new
  -- request_id (wallet_purchases_request_idx would answer `duplicate`).
  v_request := case
    when exists (select 1 from public.wallet_purchases where consumer_id = v.consumer_id and request_id = v.id)
      then gen_random_uuid()
    else v.id
  end;

  v_open := public.wallet_open_purchase(
    jsonb_build_object('consumer_id', v.consumer_id, 'place_id', p_place_id, 'amount_cents', v.amount_cents,
                       'currency', v.currency, 'livemode', v.livemode, 'stripe_account_id', p_stripe_account_id,
                       'voucher', 'bid', 'bonus_cents', v_bonus, 'application_fee_cents', v_fee,
                       'request_id', v_request, 'pay_source', 'card', 'pay_window_minutes', 10),
    '[]'::jsonb, null);
  if not coalesce((v_open ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'code',
      case when v_open ->> 'code' = 'place_cap' then 'place_cap' else 'in_progress' end);
  end if;
  v_purchase := (v_open ->> 'purchase_id')::uuid;

  update public.wallet_bids
     set status = 'accepting', accepted_place_id = p_place_id, accepted_at = v_now, accepted_bonus_bps = v_bps,
         bonus_cents = v_bonus, purchase_id = v_purchase, updated_at = v_now
   where id = v.id;
  return jsonb_build_object('ok', true, 'status', 'accepting', 'purchase_id', v_purchase, 'bonus_bps', v_bps,
                            'bonus_cents', v_bonus, 'amount_cents', v.amount_cents, 'currency', v.currency,
                            'consumer_id', v.consumer_id, 'card_pm_id', v.card_pm_id, 'livemode', v.livemode);
end;
$function$;
revoke all on function public.wallet_bid_accept_open(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.wallet_bid_accept_open(uuid, uuid, text) to service_role;
comment on function public.wallet_bid_accept_open(uuid, uuid, text) is
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole pesos rounded down; the fee is 10% of the price, owed to Mesita and charged monthly (MESITA-6645). Opens the wallet_purchases row (voucher bid, request_id = the bid id on its first Accept and a fresh uuid after a place-side release (MESITA-6591), status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch | place_off (MESITA-6588: the place is closed, its vouchers are off by Mesita, or its stripe_payments is off) | place_cap | in_progress }. Called by business-bid-accept. Service role only.';
