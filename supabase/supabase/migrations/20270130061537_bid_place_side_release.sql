-- MESITA-6591 — A place-side refusal on Accept leaves the bid live.
--
-- When a place pressed Accept and its own Stripe account refused the charge
-- (restricted, a capability off, disconnected while the stored snapshot
-- still read charging), or Mesita aborted it before confirming (pi_write,
-- fee_moved), business-bid-accept closed the bid `failed` for every place and
-- told the place "The guest's card was declined". Only a decline or a bank
-- check the absent guest cannot pass fails a bid (Docs › Credits › Bids).
--
-- Now the Edge Function releases the purchase row with a stripe_error that
-- starts `bid_place:` (bid-charge.ts, after any PaymentIntent was
-- cancelled) and calls wallet_bid_accept_release, which puts the bid back
-- to live (expired when past its time) for every place, this one included.
-- The minute cron does the same for a bid left accepting on such a row, so
-- the place-side release never reads as a failed bid.
--
--   1. wallet_bid_accept_open: re-created from 20270129213700 with one
--      change: after a release the bid's id is already a request_id among
--      the guest's purchases, so the next Accept opens its row under a fresh
--      uuid.
--   2. wallet_bid_accept_release (new): accepting → live, only for the
--      accepting place and only while its purchase is failed, never paid,
--      and released place-side.
--   3. wallet_bids_expire: re-created from 20270129150000 with the same
--      release run before an accepting bid follows a failed purchase.
--   4. wallet_bid_accept_close: re-created from 20270129150000 with one
--      new argument, p_purchase_id (default null, so the 3-argument call of
--      the Edge Function before it redeploys still resolves): when given,
--      it moves the bid only while the bid names that purchase. A stale
--      press on a released purchase never ends a bid that went back to live
--      and was taken on another purchase.
--
-- Revert: re-run wallet_bid_accept_open of 20270129213700_bid_place_gates.sql,
-- and wallet_bids_expire and wallet_bid_accept_close of 20270129150000_bids.sql
-- (dropping the 4-argument close first), in a forward migration, then drop
-- wallet_bid_accept_release.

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
  -- Mesita's 5% of the price, the voucher's rule (fee.ts saleSplit).
  v_fee := floor(v.amount_cents::numeric * 500 / 10000)::integer;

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
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole pesos rounded down; the fee is 5% of the price. Opens the wallet_purchases row (voucher bid, request_id = the bid id on its first Accept and a fresh uuid after a place-side release (MESITA-6591), status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch | place_off (MESITA-6588: the place is closed, its vouchers are off by Mesita, or its stripe_payments is off) | place_cap | in_progress }. Called by business-bid-accept. Service role only.';

-- A place-side refusal ends this place's Accept, not the bid. Under the
-- bid's row lock: only the place that is accepting, only while the purchase
-- the bid names is failed, was never paid, and was released place-side
-- (stripe_error `bid_place:*`, written by bid-charge.ts). The bid reads live
-- again (expired when past its time) with no place, bonus or purchase.
create or replace function public.wallet_bid_accept_release(p_bid_id uuid, p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
  v_now timestamptz := now();
  v_status text;
begin
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status <> 'accepting' or v.accepted_place_id is distinct from p_place_id then
    return jsonb_build_object('ok', false, 'code', 'not_accepting', 'status', v.status);
  end if;
  if not exists (
    select 1 from public.wallet_purchases p
     where p.id = v.purchase_id and p.status = 'failed' and p.paid_at is null
       and p.stripe_error like 'bid_place:%') then
    return jsonb_build_object('ok', false, 'code', 'purchase_open');
  end if;
  v_status := case when v.expires_at <= v_now then 'expired' else 'live' end;
  update public.wallet_bids
     set status = v_status, accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null,
         bonus_cents = null, purchase_id = null, failure_code = null,
         ended_at = case when v_status = 'expired' then v_now end, updated_at = v_now
   where id = v.id;
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$function$;
revoke all on function public.wallet_bid_accept_release(uuid, uuid) from public, anon, authenticated;
grant execute on function public.wallet_bid_accept_release(uuid, uuid) to service_role;
comment on function public.wallet_bid_accept_release(uuid, uuid) is
  'MESITA-6591: a place-side refusal on Accept (the place''s own Stripe account refused a non-card request, or Mesita aborted before confirming) ends that place''s Accept, not the bid. Under the bid''s row lock, only for the accepting place and only while the purchase the bid names is failed, never paid and released place-side (stripe_error bid_place:*): the bid reads live again (expired when past expires_at) with accepted_place_id, accepted_at, accepted_bonus_bps, bonus_cents and purchase_id cleared, so any place it was sent to can accept it. Answers { ok, status: live | expired } or { ok: false, code: not_found | not_accepting (+status) | purchase_open }. Called by business-bid-accept; wallet_bids_expire does the same for a bid left accepting. Service role only.';

-- Every minute: as 20270129150000, plus a bid left accepting on a purchase
-- released place-side goes back to live (or expired) before an accepting bid
-- follows a failed purchase to failed.
create or replace function public.wallet_bids_expire()
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_expired integer;
  v_accepted integer;
  v_failed integer;
begin
  -- MESITA-6591: a place-side release never fails the bid.
  update public.wallet_bids b
     set status = case when b.expires_at <= now() then 'expired' else 'live' end,
         accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null, bonus_cents = null,
         purchase_id = null, failure_code = null,
         ended_at = case when b.expires_at <= now() then now() end, updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id
     and p.status = 'failed' and p.paid_at is null and p.stripe_error like 'bid_place:%';
  update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now()
   where status = 'live' and expires_at <= now();
  get diagnostics v_expired = row_count;
  -- A live bid whose guest closed their account (consumer_id set null) is
  -- taken back: no place can win it (wallet_bid_accept_open), so no place
  -- should read it live.
  update public.wallet_bids set status = 'cancelled', ended_at = now(), updated_at = now()
   where status = 'live' and consumer_id is null;
  update public.wallet_bids b set status = 'accepted', ended_at = now(), updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id
     and (p.status in ('paid', 'refunded', 'partly_refunded') or (p.status = 'needs_review' and p.paid_at is not null));
  get diagnostics v_accepted = row_count;
  update public.wallet_bids b set status = 'failed', failure_code = coalesce(b.failure_code, 'charge_' || p.status),
         ended_at = now(), updated_at = now()
    from public.wallet_purchases p
   where b.status = 'accepting' and p.id = b.purchase_id and p.status in ('failed', 'expired');
  get diagnostics v_failed = row_count;
  return jsonb_build_object('expired', v_expired, 'accepted', v_accepted, 'failed', v_failed);
end;
$function$;
revoke all on function public.wallet_bids_expire() from public, anon, authenticated;
grant execute on function public.wallet_bids_expire() to service_role;
comment on function public.wallet_bids_expire() is
  'MESITA-6542: the expire-bids cron, every minute. MESITA-6591: first, an accepting bid whose purchase was released place-side (failed, never paid, stripe_error bid_place:*) goes back to live, or expired when past its time. Then live bids at or past expires_at become expired; a live bid whose guest closed their account (consumer_id null) becomes cancelled (not counted); an accepting bid whose purchase was paid becomes accepted, one whose purchase failed or expired becomes failed (failure_code charge_<status>). Answers the three counts (expired, accepted, failed), as before. Service role only.';

-- The end of an Accept, as 20270129150000, guarded by the press's purchase.
drop function if exists public.wallet_bid_accept_close(uuid, text, text);
create or replace function public.wallet_bid_accept_close(p_bid_id uuid, p_outcome text, p_code text default null,
                                                          p_purchase_id uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
begin
  if p_outcome not in ('accepted', 'failed') then
    return jsonb_build_object('ok', false, 'code', 'bad_outcome');
  end if;
  select * into v from public.wallet_bids where id = p_bid_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-6591: a press whose purchase the bid no longer names (released
  -- place-side, then live again or accepted on another purchase) moves
  -- nothing.
  if p_purchase_id is not null and v.purchase_id is distinct from p_purchase_id then
    return jsonb_build_object('ok', false, 'code', 'not_accepting', 'status', v.status);
  end if;
  if v.status = p_outcome then
    return jsonb_build_object('ok', true, 'status', v.status, 'replay', true);
  end if;
  if v.status <> 'accepting' then
    return jsonb_build_object('ok', false, 'code', 'not_accepting', 'status', v.status);
  end if;
  update public.wallet_bids
     set status = p_outcome, ended_at = now(), updated_at = now(),
         failure_code = case when p_outcome = 'failed' then left(coalesce(p_code, 'charge_failed'), 64) end
   where id = v.id;
  return jsonb_build_object('ok', true, 'status', p_outcome);
end;
$function$;
revoke all on function public.wallet_bid_accept_close(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.wallet_bid_accept_close(uuid, text, text, uuid) to service_role;
comment on function public.wallet_bid_accept_close(uuid, text, text, uuid) is
  'MESITA-6542: an accepting bid becomes accepted (its charge succeeded) or failed (declined; p_code kept as failure_code). Idempotent; any other status answers { ok: false, code: not_accepting }. MESITA-6591: with p_purchase_id, only while the bid names that purchase; otherwise { ok: false, code: not_accepting, status }, so a stale press never ends a bid released place-side and taken again. Called by business-bid-accept. Service role only.';
