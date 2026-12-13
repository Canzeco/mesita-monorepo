-- MESITA-6768 — Mesita's fee is taken at the charge, never billed monthly
-- (Pato, 2026-12-13: "10% is instantly, not billed monthly. consumer pays via
-- stripe connect. stripe sends the restaurant 90% and 10% to ours. then we
-- pay the stripe fee ourselves. same for bill and vouchers."). This replaces
-- the monthly charge of 20270130150000_bid_fee_monthly_charge.sql and
-- 20270131220100_mesita_fee_five_percent.sql.
--
--   1. The `charge-bid-fees` cron job goes: nothing charges a place's card
--      for Mesita's fees any more (cron-bid-fee-charge is retired in the same
--      PR).
--   2. wallet_bid_open (the eight-argument form): re-created from
--      20270201040000_bids_by_currency.sql with one change, the unpaid-fee
--      gate on place_bid_fee_charges is gone. No place's bids pause for a fee.
--   3. Comments only: wallet_bid_accept_open, pay_bill_accept_card and the
--      fee columns say the stored fee is what the charge carries to Mesita
--      when money_config.collect_fee is on, never billed later.
--
-- Contract drops (MESITA-5427): place_bid_fee_charges, place_bid_fee_lines,
-- place_fee_payment_lines, place_fee_cards, place_bid_fee_statement_open,
-- place_bid_fee_due, place_bid_fee_summary, place_bid_fee_owed,
-- place_fee_payment_owed, place_fee_purchase_billable,
-- place_fee_payment_billable and mesita_fee_since() stay, unused, until the
-- follow-up migration filed on MESITA-6768 drops them once this deploy is
-- live. Their rows are history and are kept.
--
-- Nothing here moves money. money_config.collect_fee is not touched (off).
--
-- ROLLBACK: in a forward migration, restore wallet_bid_open from
-- 20270201040000_bids_by_currency.sql and the cron job from
-- 20270130150000_bid_fee_monthly_charge.sql (and restore the retired EFs).

-- ━━━ 1. The monthly charge's cron goes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select cron.unschedule('charge-bid-fees')
where exists (select 1 from cron.job where jobname = 'charge-bid-fees');

-- ━━━ 2. wallet_bid_open: no fee pause ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.wallet_bid_open(
  p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[],
  p_card_pm_id text, p_show_profile boolean, p_livemode boolean, p_currency text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_cfg public.bid_config;
  v_places uuid[];
  v_bad uuid[];
  v_bid uuid;
  v_minutes numeric;
  v_currency text := lower(coalesce(p_currency, 'mxn'));
  v_currencies text[];
begin
  select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
  if v_bid is not null then
    return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
  end if;
  -- MESITA-6773: the amount is one of its currency's (wallet_bid_amounts);
  -- a currency bids are off in has none.
  if p_amount_cents is null or not (p_amount_cents = any (public.wallet_bid_amounts(v_currency))) then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select * into v_cfg from public.bid_config where id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_configured');
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_places from unnest(coalesce(p_place_ids, '{}')) x where x is not null;
  if cardinality(v_places) = 0 then
    return jsonb_build_object('ok', false, 'code', 'no_places');
  end if;
  if cardinality(v_places) > v_cfg.max_places then
    return jsonb_build_object('ok', false, 'code', 'too_many_places', 'max_places', v_cfg.max_places);
  end if;
  select coalesce(array_agg(x), '{}') into v_bad
    from unnest(v_places) x
   where not exists (
     select 1 from public.places p
       left join public.place_settings s on s.place_id = p.id
      where p.id = x and p.status = 'active' and lower(p.currency) in ('mxn', 'usd')
        and coalesce(s.bids, false)
        -- MESITA-6588: a closed place, one Mesita stopped selling vouchers
        -- at, or one whose owner switched card payments off takes no bid.
        and p.closed_at is null
        and not coalesce(s.admin_vouchers_off, false)
        and coalesce(s.stripe_payments, true));
  if cardinality(v_bad) > 0 then
    return jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids', to_jsonb(v_bad));
  end if;
  -- MESITA-6773: one currency per bid. Every place shares one, and it is
  -- the one the guest picked the amount in.
  select coalesce(array_agg(distinct lower(p.currency)), '{}') into v_currencies
    from public.places p where p.id = any (v_places);
  if cardinality(v_currencies) > 1 then
    return jsonb_build_object('ok', false, 'code', 'mixed_currency', 'place_ids', to_jsonb(v_places));
  end if;
  if v_currencies[1] is distinct from v_currency then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch', 'currency', v_currencies[1]);
  end if;
  -- MESITA-6646: a bid is a race, so it goes to at least min_places places.
  -- After the place checks: one place that cannot take a bid is still
  -- refused by name.
  if cardinality(v_places) < v_cfg.min_places then
    return jsonb_build_object('ok', false, 'code', 'too_few_places', 'min_places', v_cfg.min_places);
  end if;
  -- MESITA-6646: the fall, then hold_min minutes at the floor.
  v_minutes := (v_cfg.start_bps - v_cfg.floor_bps)::numeric / v_cfg.decay_bps_per_min + v_cfg.hold_min;
  -- The guest's own bid past its time ends now, not at the next minute of
  -- the cron: it must not hold the one-live-bid rule against a new bid.
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where consumer_id = p_consumer_id and status = 'live' and expires_at <= now();
  begin
    insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                    decay_bps_per_min, expires_at, show_profile, card_pm_id)
    values (p_consumer_id, p_request_id, p_livemode, v_currency, p_amount_cents, v_cfg.start_bps, v_cfg.floor_bps,
            v_cfg.decay_bps_per_min, now() + make_interval(secs => v_minutes * 60), coalesce(p_show_profile, false),
            p_card_pm_id)
    returning id into v_bid;
  exception when unique_violation then
    select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
    if v_bid is not null then
      return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
    end if;
    select id into v_bid from public.wallet_bids
     where consumer_id = p_consumer_id and status in ('live', 'accepting') limit 1;
    return jsonb_build_object('ok', false, 'code', 'live_bid', 'bid_id', v_bid);
  end;
  insert into public.wallet_bid_places (bid_id, place_id) select v_bid, x from unnest(v_places) x;
  return jsonb_build_object('ok', true, 'bid_id', v_bid);
end;
$function$;

revoke all on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text) to service_role;
comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text) is
  'MESITA-6542, MESITA-6646, MESITA-6773: a guest sends one bid in p_currency (mxn or usd; null is mxn) of one of wallet_bid_amounts(p_currency) to bid_config.min_places..max_places places, each active, in MXN or USD, with place_settings.bids on, not closed (places.closed_at null), admin_vouchers_off off and stripe_payments on (MESITA-6588), all in one currency (MESITA-6768: no Mesita fee pause, the fee is taken at the charge) and that one p_currency. Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay + hold_min minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | mixed_currency (+place_ids) | currency_mismatch (+currency: the places'') | too_few_places (+min_places) | live_bid (+bid_id) }. Called by consumer-bid-send. Service role only.';

-- ━━━ 3. What the stored fee means now ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

comment on function public.wallet_bid_accept_open(uuid, uuid, text) is
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole units of the bid''s currency (pesos or dollars) rounded down (MESITA-6773); the fee is 10% of the price, stored as application_fee_cents and taken by the bid''s charge as Stripe''s application fee when money_config.collect_fee is on, never billed later (MESITA-6768). Opens the wallet_purchases row (voucher bid, request_id = the bid id on its first Accept and a fresh uuid after a place-side release (MESITA-6591), status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch | place_off | place_cap | in_progress }. Called by business-bid-accept. Service role only.';

comment on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz) is
  'MESITA-6653, MESITA-6725, MESITA-6768: the guest''s Pay by card on a sent bill, only while the place''s pay_cards is On and p_stripe_account charges for it. Holds the credit on ONE wallet_payments row (part card) whose application_fee_cents is Mesita''s 5% of the card part of the bill (never the tip), taken by the card charge as Stripe''s application fee when money_config.collect_fee is on (bills/bill-card.ts), never billed later, and sets charging_at, so nothing ends the ticket until Stripe answers. Refuses a card part under Stripe''s minimum (card_minimum), a bill the waiter already received (received) and one credit covers (nothing_to_charge). The same version again replays the same row. Service role only.';

comment on column public.wallet_payments.fee_collected is
  'Whether this payment''s card charge carried Mesita''s fee (MESITA-6768). application_fee: the PaymentIntent was created with application_fee_amount = the stored application_fee_cents, so Stripe moved the fee to Mesita at the charge; written by bills/pay.ts markBillCardFeeAtCharge before the PaymentIntent exists, only when money_config.collect_fee is on. invoice: the column default; the charge carried no fee and nothing bills it later. A refund Mesita makes returns the fee''s share only on an application_fee row.';

comment on column public.wallet_payments.application_fee_cents is
  'Mesita''s fee on the card part of the payment, never on the tip: 5% of the card part, written by pay_bill_accept_card (MESITA-6725). Mesita receives it only when the card charge carried it (fee_collected = application_fee, MESITA-6768); nothing bills it later.';

comment on column public.wallet_purchases.application_fee_cents is
  'Mesita''s fee: a voucher''s 5% of the price (never the bonus), a bid''s 10% of the price, computed once when the row opens. Mesita receives it only when the charge carried it (fee_collected = application_fee, MESITA-5548, MESITA-6768); nothing bills it later.';
