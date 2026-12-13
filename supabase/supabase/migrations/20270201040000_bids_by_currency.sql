-- MESITA-6773 (Bids 9, parent MESITA-6764) — Bids in the USA: a bid is in its
-- places' currency. Mexico keeps MX$200, MX$500 and MX$1,000; the USA has
-- US$20, 50, 100, 200 and 500 (Pato, 2026-12-11). Bids stay off in any other
-- currency. One currency per bid. The 10% fee, the clock and the bonus wait
-- do not move.
--
--   1. wallet_bid_amounts(currency): the amounts per currency, the SQL twin
--      of packages/place-profile/src/lib/bid-amounts.ts (bids.test.ts pins
--      them equal).
--   2. wallet_bids.amount_cents: the peso-only CHECK becomes one per
--      currency (wallet_bids_amount_by_currency_check).
--   3. wallet_bid_open gains p_currency: the currency the guest picked the
--      amount in. Every place must be active in MXN or USD (else
--      place_unavailable), all in one currency (else mixed_currency), and
--      that currency the guest's (else currency_mismatch). The bid is written
--      in it, never a hard-coded 'mxn'. The seven-argument form stays, as
--      pesos, for the consumer-bid-send that main runs until this deploy is
--      live (contract-drops); drop it in a later migration.
--   4. wallet_bid_accept_open: re-created from 20270130140000 with one change,
--      a bid in a currency bids are off in answers currency_mismatch. The
--      bonus rounding, floor(x / 100) * 100 on hundredths, is already whole
--      units in pesos and dollars alike.
--
-- ROLLBACK: in a forward migration, restore wallet_bid_open from
-- 20270130150000_bid_fee_monthly_charge.sql and wallet_bid_accept_open from
-- 20270130140000_fee_rates_zero_and_ten.sql, drop the eight-argument
-- wallet_bid_open and wallet_bid_amounts, and put back the peso CHECK once no
-- dollar bid exists.

-- ━━━ 1. The amounts per currency ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.wallet_bid_amounts(p_currency text)
 returns integer[]
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case lower(coalesce(p_currency, ''))
    when 'mxn' then array[20000, 50000, 100000]
    when 'usd' then array[2000, 5000, 10000, 20000, 50000]
    else '{}'::integer[]
  end;
$function$;
revoke all on function public.wallet_bid_amounts(text) from public, anon, authenticated;
grant execute on function public.wallet_bid_amounts(text) to service_role;
comment on function public.wallet_bid_amounts(text) is
  'MESITA-6773: the amounts a guest may bid in a currency, in hundredths: mxn 20000, 50000, 100000 (MX$200, MX$500, MX$1,000); usd 2000, 5000, 10000, 20000, 50000 (US$20 to US$500); empty in any other currency (bids are off there). The twin of packages/place-profile/src/lib/bid-amounts.ts BID_AMOUNTS_BY_CURRENCY.';

-- ━━━ 2. The CHECK per currency ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$
declare r record;
begin
  -- The peso-only CHECK was written inline in 20270129150000_bids.sql, so
  -- its name is Postgres's: found by what it says, not by name.
  for r in
    select c.conname from pg_constraint c
     where c.conrelid = 'public.wallet_bids'::regclass and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%amount_cents%20000%50000%100000%'
       and pg_get_constraintdef(c.oid) not ilike '%currency%'
  loop
    execute format('alter table public.wallet_bids drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.wallet_bids drop constraint if exists wallet_bids_amount_by_currency_check;
alter table public.wallet_bids add constraint wallet_bids_amount_by_currency_check check (
  (currency = 'mxn' and amount_cents in (20000, 50000, 100000))
  or (currency = 'usd' and amount_cents in (2000, 5000, 10000, 20000, 50000)));

-- ━━━ 3. wallet_bid_open, in the places' currency ━━━━━━━━━━━━━━━━━━━━━━━━━━━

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
        and coalesce(s.stripe_payments, true)
        -- MESITA-6648: a place whose Mesita fee on bids is unpaid (a
        -- failed charge, or no card) takes no new bid until it pays.
        and not exists (
          select 1 from public.place_bid_fee_charges c
           where c.place_id = p.id and c.livemode = p_livemode
             and c.status in ('failed', 'no_card')));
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
  'MESITA-6542, MESITA-6646, MESITA-6773: a guest sends one bid in p_currency (mxn or usd; null is mxn) of one of wallet_bid_amounts(p_currency) to bid_config.min_places..max_places places, each active, in MXN or USD, with place_settings.bids on, not closed (places.closed_at null), admin_vouchers_off off and stripe_payments on (MESITA-6588), with no unpaid Mesita fee (MESITA-6648), all in one currency and that one p_currency. Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay + hold_min minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | mixed_currency (+place_ids) | currency_mismatch (+currency: the places'') | too_few_places (+min_places) | live_bid (+bid_id) }. Called by consumer-bid-send. Service role only.';

-- The seven-argument form main's consumer-bid-send calls until this deploy is
-- live: pesos, as before.
create or replace function public.wallet_bid_open(
  p_consumer_id uuid, p_request_id uuid, p_amount_cents integer, p_place_ids uuid[],
  p_card_pm_id text, p_show_profile boolean, p_livemode boolean)
 returns jsonb
 language sql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select public.wallet_bid_open(p_consumer_id, p_request_id, p_amount_cents, p_place_ids,
                                p_card_pm_id, p_show_profile, p_livemode, 'mxn'::text);
$function$;
revoke all on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) to service_role;
comment on function public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean) is
  'MESITA-6773: the peso form of wallet_bid_open(..., p_currency), for a caller that names no currency. Drop once nothing calls it. Service role only.';

-- ━━━ 4. wallet_bid_accept_open: bids only in MXN and USD ━━━━━━━━━━━━━━━━━━━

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
  -- MESITA-6773: bids are on in pesos and dollars only, and the place takes
  -- the bid's own currency.
  if v.currency not in ('mxn', 'usd')
     or not exists (select 1 from public.places where id = p_place_id and status = 'active' and lower(currency) = v.currency) then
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
  -- The bonus in whole units of the bid's currency, rounded down: whole
  -- pesos or whole dollars, both counted in hundredths (Pato's mockup:
  -- MX$1,000 at 70.42% gives MX$704; US$50 at 41% gives US$20).
  -- bid-amounts.ts bidBonusCents is the twin.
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
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole units of the bid''s currency (pesos or dollars) rounded down (MESITA-6773); the fee is 10% of the price, owed to Mesita and charged monthly (MESITA-6645). Opens the wallet_purchases row (voucher bid, request_id = the bid id on its first Accept and a fresh uuid after a place-side release (MESITA-6591), status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch (the place does not take the bid''s currency, or bids are off in it) | place_off (MESITA-6588: the place is closed, its vouchers are off by Mesita, or its stripe_payments is off) | place_cap | in_progress }. Called by business-bid-accept. Service role only.';
