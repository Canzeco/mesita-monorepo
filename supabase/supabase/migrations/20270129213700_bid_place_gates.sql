-- MESITA-6588 — Bids obey a place's closure and voucher switches.
--
-- admin_close_place promises that no voucher sells and no bill opens at a
-- closed place, but the bid RPCs never read places.closed_at or the voucher
-- switches. With `bids` on, the owner of a closed place could press Accept
-- and the guest's card would be charged off-session for up to MX$1,000 of
-- credit at a place Mesita is winding down. A bid is a card charge for
-- credit, so it now obeys the same three gates as a voucher:
--
--   1. places.closed_at is null (the place is not closed);
--   2. place_settings.admin_vouchers_off is off (Mesita's switch);
--   3. place_settings.stripe_payments is on (the owner's "stops cards and
--      vouchers" switch).
--
-- wallet_bid_open refuses such a place by name (place_unavailable);
-- wallet_bid_accept_open refuses it under the bid's lock, before
-- wallet_open_purchase, with the new code place_off. Both functions are
-- re-created from their latest definition (20270129150000_bids.sql) with only
-- these checks added; signatures, grants and every other answer are
-- unchanged. Bids already accepted before a closure go through the existing
-- closure refund like any voucher.
--
-- Revert: re-run the two CREATE OR REPLACE statements of
-- 20270129150000_bids.sql in a forward migration.

create or replace function public.wallet_bid_open(
  p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[],
  p_card_pm_id text, p_show_profile boolean, p_livemode boolean)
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
begin
  select id into v_bid from public.wallet_bids where consumer_id = p_consumer_id and request_id = p_request_id;
  if v_bid is not null then
    return jsonb_build_object('ok', true, 'bid_id', v_bid, 'replay', true);
  end if;
  if p_amount_cents is null or p_amount_cents not in (20000, 50000, 100000) then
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
      where p.id = x and p.status = 'active' and lower(p.currency) = 'mxn'
        and coalesce(s.bids, false)
        -- MESITA-6588: a closed place, one Mesita stopped selling vouchers
        -- at, or one whose owner switched card payments off takes no bid.
        and p.closed_at is null
        and not coalesce(s.admin_vouchers_off, false)
        and coalesce(s.stripe_payments, true));
  if cardinality(v_bad) > 0 then
    return jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids', to_jsonb(v_bad));
  end if;
  v_minutes := (v_cfg.start_bps - v_cfg.floor_bps)::numeric / v_cfg.decay_bps_per_min;
  -- The guest's own bid past its time ends now, not at the next minute of
  -- the cron: it must not hold the one-live-bid rule against a new bid.
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where consumer_id = p_consumer_id and status = 'live' and expires_at <= now();
  begin
    insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                    decay_bps_per_min, expires_at, show_profile, card_pm_id)
    values (p_consumer_id, p_request_id, p_livemode, 'mxn', p_amount_cents, v_cfg.start_bps, v_cfg.floor_bps,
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
revoke all on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) to service_role;
comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) is
  'MESITA-6542: a guest sends one bid of MX$200, MX$500 or MX$1,000 (amount in centavos) to 1..bid_config.max_places places, each active, in MXN, with place_settings.bids on, not closed (places.closed_at null), admin_vouchers_off off and stripe_payments on (MESITA-6588). Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | live_bid (+bid_id: the guest already has a live or accepting bid) }. Called by consumer-bid-send. Service role only.';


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
  -- Mesita's 5% of the price, the voucher's rule (fee.ts saleSplit).
  v_fee := floor(v.amount_cents::numeric * 500 / 10000)::integer;

  v_open := public.wallet_open_purchase(
    jsonb_build_object('consumer_id', v.consumer_id, 'place_id', p_place_id, 'amount_cents', v.amount_cents,
                       'currency', v.currency, 'livemode', v.livemode, 'stripe_account_id', p_stripe_account_id,
                       'voucher', 'bid', 'bonus_cents', v_bonus, 'application_fee_cents', v_fee,
                       'request_id', v.id, 'pay_source', 'card', 'pay_window_minutes', 10),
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
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole pesos rounded down; the fee is 5% of the price. Opens the wallet_purchases row (voucher bid, request_id = the bid id, status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch | place_off (MESITA-6588: the place is closed, its vouchers are off by Mesita, or its stripe_payments is off) | place_cap | in_progress }. Called by business-bid-accept. Service role only.';
