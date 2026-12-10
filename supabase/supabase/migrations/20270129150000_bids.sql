-- MESITA-6542 — Bids 1: the backend of Bid Credits (Pato, 2026-12-09).
--
-- A guest bids MX$200, MX$500 or MX$1,000 for credits and sends it to the
-- places they pick. The bonus starts at 100% and falls 2 points a minute down
-- to 20%, so a bid lives 40 minutes. The first place that accepts it by hand
-- gets the money; every other place reads "Taken by another place". Ships dark
-- behind the `bids` flag (feature_flags, off); turning it on with real money
-- is Pato's (needs-human).
--
-- How the money moves (Bids 0, MESITA-6541): no hold at send. The guest's
-- saved card is checked at send; at Accept the server charges the winning
-- place's own account off-session, the same direct charge as a voucher. The
-- charge rides a wallet_purchases row (voucher = 'bid'), so the settle paths,
-- the credit (paid now, bonus 3 hours later), capacity, refunds and disputes
-- are the voucher's. A win is written only after that charge succeeds; a
-- failed charge sets the bid to failed.
--
--   1. bid_config: the one row of numbers (start 100%, floor 20%, 2 points a
--      minute, at most 10 places a bid). Configuration: the reset keeps it.
--   2. wallet_bids and wallet_bid_places, EF-only. One live bid per guest.
--   3. wallet_purchases.voucher may be 'bid'.
--   4. place_settings.bids: the owner's switch (default on); off, the place
--      takes no new bids.
--   5. The RPCs, service role only: wallet_bid_bonus_bps (the falling bonus),
--      wallet_bid_open, wallet_bid_cancel, wallet_bid_accept_open,
--      wallet_bid_accept_close, wallet_bids_expire.
--   6. The cron job expire-bids, every minute, pure SQL.
--
-- Safe on live data: new tables, one new column with a default, one CHECK
-- widened, new functions, one cron job. Nothing existing changes meaning.
-- Rollback: select cron.unschedule('expire-bids'); drop the six functions,
-- wallet_bid_places, wallet_bids and bid_config; delete the bid_config row
-- from admin_reset_preserve; alter table place_settings drop column bids;
-- put wallet_purchases_voucher_check back without 'bid' (only once no row
-- holds it).

-- ── 1. The numbers ─────────────────────────────────────────────────────────

create table if not exists public.bid_config (
  id boolean primary key default true check (id),
  start_bps integer not null default 10000 check (start_bps between 1 and 10000),
  floor_bps integer not null default 2000,
  decay_bps_per_min integer not null default 200 check (decay_bps_per_min between 1 and 10000),
  max_places integer not null default 10 check (max_places between 1 and 50),
  updated_at timestamptz not null default now(),
  constraint bid_config_floor_check check (floor_bps between 0 and start_bps - 1)
);
alter table public.bid_config enable row level security;
revoke all on public.bid_config from public, anon, authenticated;
grant select, insert, update on public.bid_config to service_role;
insert into public.bid_config (id) values (true) on conflict (id) do nothing;
comment on table public.bid_config is
  'MESITA-6542: the Bids numbers, one row. A bid starts at start_bps (100%) and its bonus falls decay_bps_per_min (2 points) a minute down to floor_bps (20%); it lives (start_bps - floor_bps) / decay_bps_per_min minutes (40). A guest sends one bid to at most max_places places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';

insert into public.admin_reset_preserve (table_name, reason) values
  ('bid_config', 'MESITA-6542: the Bids numbers (start, floor, fall a minute) are configuration, not operational data.')
on conflict (table_name) do nothing;

-- ── 2. The bids ────────────────────────────────────────────────────────────

create table if not exists public.wallet_bids (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid references public.consumers(id) on delete set null,
  request_id uuid not null,
  livemode boolean not null,
  currency text not null default 'mxn' check (currency ~ '^[a-z]{3}$'),
  amount_cents integer not null check (amount_cents in (20000, 50000, 100000)),
  start_bps integer not null check (start_bps between 1 and 10000),
  floor_bps integer not null,
  decay_bps_per_min integer not null check (decay_bps_per_min between 1 and 10000),
  expires_at timestamptz not null,
  show_profile boolean not null default false,
  card_pm_id text not null check (card_pm_id ~ '^pm_[A-Za-z0-9_]{1,250}$'),
  status text not null default 'live'
    check (status in ('live', 'accepting', 'accepted', 'expired', 'cancelled', 'failed')),
  accepted_place_id uuid references public.places(id) on delete set null,
  accepted_at timestamptz,
  accepted_bonus_bps integer check (accepted_bonus_bps is null or accepted_bonus_bps between 0 and 10000),
  bonus_cents integer check (bonus_cents is null or bonus_cents >= 0),
  purchase_id uuid references public.wallet_purchases(id) on delete set null,
  failure_code text check (failure_code is null or length(failure_code) <= 64),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallet_bids_floor_check check (floor_bps between 0 and start_bps - 1),
  constraint wallet_bids_request_once unique (consumer_id, request_id),
  constraint wallet_bids_accept_shape check (
    status in ('live', 'expired', 'cancelled')
    or (status = 'failed')
    or (accepted_place_id is not null and accepted_at is not null and accepted_bonus_bps is not null
        and bonus_cents is not null)
  )
);
create unique index if not exists wallet_bids_one_live_idx
  on public.wallet_bids (consumer_id) where status in ('live', 'accepting');
create index if not exists wallet_bids_status_expires_idx on public.wallet_bids (status, expires_at);
create index if not exists wallet_bids_purchase_idx on public.wallet_bids (purchase_id);
create index if not exists wallet_bids_accepted_place_idx on public.wallet_bids (accepted_place_id);
alter table public.wallet_bids enable row level security;
revoke all on public.wallet_bids from public, anon, authenticated;
grant select, insert, update on public.wallet_bids to service_role;
comment on table public.wallet_bids is
  'MESITA-6542: one guest bid for credits. status: live (sent, waiting for a place) → accepting (a place pressed Accept, its charge is running) → accepted (charged; purchase_id names the wallet_purchases row that carries the credit); or expired (40 minutes passed), cancelled (the guest), failed (the winning charge was declined). Each bid keeps the numbers it was sent with (start_bps, floor_bps, decay_bps_per_min, expires_at). card_pm_id is the guest''s saved card on Mesita''s platform customer; show_profile lets places see the guest''s name and photo. One live or accepting bid per guest (wallet_bids_one_live_idx). Written only by the wallet_bid_* RPCs. EF-only.';

create table if not exists public.wallet_bid_places (
  bid_id uuid not null references public.wallet_bids(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  primary key (bid_id, place_id)
);
create index if not exists wallet_bid_places_place_idx on public.wallet_bid_places (place_id);
alter table public.wallet_bid_places enable row level security;
revoke all on public.wallet_bid_places from public, anon, authenticated;
grant select, insert on public.wallet_bid_places to service_role;
comment on table public.wallet_bid_places is
  'MESITA-6542: the places one bid was sent to; only these may accept it. EF-only.';

-- ── 3. A purchase may carry a bid ──────────────────────────────────────────

alter table public.wallet_purchases drop constraint wallet_purchases_voucher_check;
alter table public.wallet_purchases add constraint wallet_purchases_voucher_check
  check (voucher is null or voucher = any (array['voucher_200', 'voucher_1000', 'voucher_5000', 'voucher_welcome', 'bid']));

-- ── 4. The owner's switch ──────────────────────────────────────────────────

alter table public.place_settings add column if not exists bids boolean not null default true;
comment on column public.place_settings.bids is
  'MESITA-6542: the place takes guest bids (Business › Payments › Bids). Default on; off, no new bid can name the place. Whether a place can win a bid is decided at Accept: Stripe charging and room on its credit lines for the full credit.';

-- ── 5. The RPCs ────────────────────────────────────────────────────────────

-- The falling bonus at one instant, in basis points (10000 = 100%). Falls
-- continuously: decay_bps_per_min for each full or partial minute, rounded
-- down to the basis point, never under the floor.
create or replace function public.wallet_bid_bonus_bps(
  p_created_at timestamptz, p_start_bps integer, p_floor_bps integer, p_decay_bps_per_min integer, p_at timestamptz)
 returns integer
 language sql
 immutable
 set search_path to pg_catalog, pg_temp
as $function$
  select greatest(
    p_floor_bps,
    least(p_start_bps,
          p_start_bps - floor(p_decay_bps_per_min::numeric
                              * greatest(0::numeric, extract(epoch from (p_at - p_created_at))::numeric) / 60)::integer));
$function$;
revoke all on function public.wallet_bid_bonus_bps(timestamptz, integer, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_bid_bonus_bps(timestamptz, integer, integer, integer, timestamptz) to service_role;
comment on function public.wallet_bid_bonus_bps(timestamptz, integer, integer, integer, timestamptz) is
  'MESITA-6542: a bid''s bonus at p_at in basis points: p_start_bps less p_decay_bps_per_min for every minute (fractions counted) since p_created_at, rounded down, never under p_floor_bps nor over p_start_bps. Mirrored by bidBonusBps in _shared/wallet/bids.ts. Service role only.';

-- A guest sends a bid. Idempotent on (consumer, request_id): the same request
-- again answers the same bid. The amount, the places (at least one, at most
-- bid_config.max_places, each active, in pesos, its bids switch on) and the
-- one-live-bid rule are checked here; the caller checked the card and each
-- place's Stripe account.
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
        and coalesce(s.bids, false));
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
  'MESITA-6542: a guest sends one bid of MX$200, MX$500 or MX$1,000 (amount in centavos) to 1..bid_config.max_places places, each active, in MXN and with place_settings.bids on. Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | live_bid (+bid_id: the guest already has a live or accepting bid) }. Called by consumer-bid-send. Service role only.';

-- The guest takes a live bid back. A bid a place is charging cannot be.
create or replace function public.wallet_bid_cancel(p_consumer_id uuid, p_bid_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_bids;
begin
  select * into v from public.wallet_bids where id = p_bid_id and consumer_id = p_consumer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'status', 'cancelled', 'replay', true);
  end if;
  if v.status = 'live' and v.expires_at <= now() then
    update public.wallet_bids set status = 'expired', ended_at = now(), updated_at = now() where id = v.id;
    return jsonb_build_object('ok', false, 'code', 'not_live', 'status', 'expired');
  end if;
  if v.status <> 'live' then
    return jsonb_build_object('ok', false, 'code', 'not_live', 'status', v.status);
  end if;
  update public.wallet_bids set status = 'cancelled', ended_at = now(), updated_at = now() where id = v.id;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$function$;
revoke all on function public.wallet_bid_cancel(uuid, uuid) from public, anon, authenticated;
grant execute on function public.wallet_bid_cancel(uuid, uuid) to service_role;
comment on function public.wallet_bid_cancel(uuid, uuid) is
  'MESITA-6542: the guest cancels their own live bid, under the bid''s row lock. Answers { ok, status: cancelled } (replay: true when it already was) or { ok: false, code: not_found | not_live (+status: accepting, accepted, expired, failed) }. A bid past its time reads expired. Called by consumer-bid-cancel. Service role only.';

-- A place presses Accept. Under the bid's row lock: the bid must be live,
-- before its time, and sent to this place; the bonus is read at this instant;
-- the purchase row that will carry the credit opens through
-- wallet_open_purchase, which checks the place's room for the full credit
-- (paid amount + bonus) inside the place's lock. Only then the bid reads
-- accepting. Nothing is charged here.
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
  'MESITA-6542: the first step of a place''s Accept, under the bid''s row lock. The bid must be live, before expires_at and sent to p_place_id; the bonus is wallet_bid_bonus_bps at now(), in whole pesos rounded down; the fee is 5% of the price. Opens the wallet_purchases row (voucher bid, request_id = the bid id, status opening) through wallet_open_purchase, which refuses place_cap when the place''s room under its credit lines is less than the full credit. Then the bid reads accepting, naming the place, the bonus and the purchase. Charges nothing. Answers { ok, status: accepting, purchase_id, bonus_bps, bonus_cents, amount_cents, currency, consumer_id, card_pm_id, livemode } (replay: true for the same place again) or { ok: false, code: no_account | not_found | taken | expired | cancelled | failed | currency_mismatch | place_cap | in_progress }. Called by business-bid-accept. Service role only.';

-- The end of an Accept: the charge succeeded (accepted) or did not (failed).
-- Only an accepting bid moves; an accepted bid never fails.
create or replace function public.wallet_bid_accept_close(p_bid_id uuid, p_outcome text, p_code text default null)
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
revoke all on function public.wallet_bid_accept_close(uuid, text, text) from public, anon, authenticated;
grant execute on function public.wallet_bid_accept_close(uuid, text, text) to service_role;
comment on function public.wallet_bid_accept_close(uuid, text, text) is
  'MESITA-6542: an accepting bid becomes accepted (its charge succeeded) or failed (declined; p_code kept as failure_code). Idempotent; any other status answers { ok: false, code: not_accepting }. Called by business-bid-accept and wallet_bids_expire. Service role only.';

-- Every minute: live bids past their time expire, and an accepting bid
-- follows its purchase (paid → accepted; failed or expired → failed). An
-- accepting bid whose purchase is still being paid waits.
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
  'MESITA-6542: the expire-bids cron, every minute. Live bids at or past expires_at become expired; a live bid whose guest closed their account (consumer_id null) becomes cancelled (not counted); an accepting bid whose purchase was paid becomes accepted, one whose purchase failed or expired becomes failed (failure_code charge_<status>). Answers the three counts. Service role only.';

-- ── 6. The cron job ────────────────────────────────────────────────────────

select cron.unschedule('expire-bids')
where exists (select 1 from cron.job where jobname = 'expire-bids');

select cron.schedule('expire-bids', '* * * * *', $$select public.wallet_bids_expire()$$);
