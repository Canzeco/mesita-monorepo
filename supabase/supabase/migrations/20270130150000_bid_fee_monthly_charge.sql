-- MESITA-6648 — Mesita's 10% on bids, charged to the place's card monthly
-- (parent MESITA-6645; Pato, 2026-12-10: "Monthly charge").
--
--   1. place_fee_cards: the card a place keeps with Mesita, one Stripe
--      customer on Mesita's own account per place and mode. The owner adds
--      it from Business > Payments (Checkout in setup mode).
--   2. place_bid_fee_charges: one row per monthly charge; place_bid_fee_lines
--      ties each bid purchase to at most one charge (unique), so a row is
--      never charged twice and a total under the minimum carries forward.
--   3. place_bid_fee_statement_open: cuts a place's statement from every
--      unstated bid row paid before p_before, atomically; returns the open
--      one when there is one (at most one open per place and mode).
--   4. place_bid_fee_due / place_bid_fee_summary: the cron's work list and
--      the Payments page's numbers.
--   5. wallet_bid_open: a place with a failed or no-card statement in that
--      mode takes no new bid (the place gate); the rest of the body is
--      20270130125000_bid_clock_50_hold_min_two.sql's.
--   6. Job `charge-bid-fees`, daily 15:00 UTC (09:00 Mexico City), calls
--      cron-bid-fee-charge. Behind the `bid_fee_charge` flag: off, it does
--      nothing.
--
-- KILL SWITCH: select cron.unschedule('charge-bid-fees');
-- ROLLBACK: unschedule; restore wallet_bid_open from 20270130125000; drop the
-- three functions and three tables (no other object reads them).

create table if not exists public.place_fee_cards (
  place_id uuid not null references public.places(id) on delete cascade,
  livemode boolean not null,
  stripe_customer text not null,
  payment_method text,
  card_brand text,
  card_last4 text,
  added_by uuid,
  updated_at timestamptz not null default now(),
  primary key (place_id, livemode)
);
alter table public.place_fee_cards enable row level security;
revoke all on public.place_fee_cards from public, anon, authenticated;
comment on table public.place_fee_cards is
  'MESITA-6648: the card a place keeps with Mesita for its 10% fee on bids. One Stripe customer on Mesita''s own account per place and mode; payment_method is the card the monthly charge uses (null until the owner finishes Checkout). EF-only.';

create table if not exists public.place_bid_fee_charges (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  livemode boolean not null,
  currency text not null default 'mxn',
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'no_card')),
  attempts integer not null default 0,
  stripe_payment_intent_id text,
  last_error text,
  cut_before timestamptz not null,
  created_at timestamptz not null default now(),
  tried_at timestamptz,
  paid_at timestamptz,
  check ((status = 'paid') = (paid_at is not null))
);
create unique index if not exists place_bid_fee_charges_one_open
  on public.place_bid_fee_charges (place_id, livemode) where status <> 'paid';
alter table public.place_bid_fee_charges enable row level security;
revoke all on public.place_bid_fee_charges from public, anon, authenticated;
comment on table public.place_bid_fee_charges is
  'MESITA-6648: one monthly charge of Mesita''s 10% on a place''s bids, on Mesita''s own Stripe account. pending -> paid, or failed / no_card (the place takes no new bid until it is paid). At most one unpaid per place and mode. EF-only.';

create table if not exists public.place_bid_fee_lines (
  purchase_id uuid primary key references public.wallet_purchases(id) on delete restrict,
  charge_id uuid not null references public.place_bid_fee_charges(id) on delete cascade,
  fee_cents integer not null check (fee_cents >= 0)
);
create index if not exists place_bid_fee_lines_charge on public.place_bid_fee_lines (charge_id);
alter table public.place_bid_fee_lines enable row level security;
revoke all on public.place_bid_fee_lines from public, anon, authenticated;
comment on table public.place_bid_fee_lines is
  'MESITA-6648: each bid purchase in at most one monthly fee charge, with the fee it owed when the charge was cut. EF-only.';

-- What a bid row owes Mesita: its stored fee, less the share refunded; a lost
-- dispute owes nothing. Rows still opening or failed are never owed.
create or replace function public.place_bid_fee_owed(p wallet_purchases)
 returns integer
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when p.status not in ('paid', 'partly_refunded') or p.dispute_status = 'lost'
      or coalesce(p.amount_cents, 0) <= 0 then 0
    else floor(coalesce(p.application_fee_cents, 0)::numeric
               * greatest(p.amount_cents - coalesce(p.refunded_cents, 0), 0)
               / p.amount_cents)::integer
  end
$function$;
revoke all on function public.place_bid_fee_owed(wallet_purchases) from public, anon, authenticated;
grant execute on function public.place_bid_fee_owed(wallet_purchases) to service_role;

create or replace function public.place_bid_fee_statement_open(
  p_place_id uuid, p_livemode boolean, p_before timestamptz, p_min_cents integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_open public.place_bid_fee_charges;
  v_total integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('place_bid_fee:' || p_place_id::text || ':' || p_livemode::text));
  select * into v_open from public.place_bid_fee_charges
   where place_id = p_place_id and livemode = p_livemode and status <> 'paid';
  if found then
    return jsonb_build_object('ok', true, 'charge', to_jsonb(v_open), 'cut', false);
  end if;
  select coalesce(sum(public.place_bid_fee_owed(w)), 0) into v_total
    from public.wallet_purchases w
   where w.place_id = p_place_id and w.livemode = p_livemode and w.voucher = 'bid'
     and w.fee_collected = 'invoice' and w.paid_at < p_before
     and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id);
  if v_total < greatest(p_min_cents, 1) then
    return jsonb_build_object('ok', true, 'charge', null, 'owed_cents', v_total, 'cut', false);
  end if;
  insert into public.place_bid_fee_charges (place_id, livemode, amount_cents, cut_before)
  values (p_place_id, p_livemode, v_total, p_before)
  returning id into v_id;
  insert into public.place_bid_fee_lines (purchase_id, charge_id, fee_cents)
  select w.id, v_id, public.place_bid_fee_owed(w)
    from public.wallet_purchases w
   where w.place_id = p_place_id and w.livemode = p_livemode and w.voucher = 'bid'
     and w.fee_collected = 'invoice' and w.paid_at < p_before
     and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id);
  select * into v_open from public.place_bid_fee_charges where id = v_id;
  return jsonb_build_object('ok', true, 'charge', to_jsonb(v_open), 'cut', true);
end
$function$;
revoke all on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) to service_role;
comment on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) is
  'MESITA-6648: the place''s unpaid fee charge in that mode if there is one; else cuts a new one from every unstated bid row paid before p_before (each row''s place_bid_fee_owed), when the total reaches p_min_cents. Atomic under a per-place lock.';

create or replace function public.place_bid_fee_due(p_livemode boolean, p_before timestamptz)
 returns setof uuid
 language sql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select c.place_id from public.place_bid_fee_charges c
   where c.livemode = p_livemode and c.status <> 'paid'
  union
  select w.place_id from public.wallet_purchases w
   where w.livemode = p_livemode and w.voucher = 'bid' and w.fee_collected = 'invoice'
     and w.paid_at < p_before and w.place_id is not null
     and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id)
$function$;
revoke all on function public.place_bid_fee_due(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.place_bid_fee_due(boolean, timestamptz) to service_role;

create or replace function public.place_bid_fee_summary(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  select jsonb_build_object(
    'unstated_cents', (
      select coalesce(sum(public.place_bid_fee_owed(w)), 0)
        from public.wallet_purchases w
       where w.place_id = p_place_id and w.livemode = p_livemode and w.voucher = 'bid'
         and w.fee_collected = 'invoice'
         and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id)),
    'open', (
      select to_jsonb(c) from public.place_bid_fee_charges c
       where c.place_id = p_place_id and c.livemode = p_livemode and c.status <> 'paid'),
    'last_paid', (
      select to_jsonb(c) from public.place_bid_fee_charges c
       where c.place_id = p_place_id and c.livemode = p_livemode and c.status = 'paid'
       order by c.paid_at desc limit 1),
    'card', (
      select jsonb_build_object('brand', f.card_brand, 'last4', f.card_last4)
        from public.place_fee_cards f
       where f.place_id = p_place_id and f.livemode = p_livemode and f.payment_method is not null))
$function$;
revoke all on function public.place_bid_fee_summary(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_bid_fee_summary(uuid, boolean) to service_role;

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
  'MESITA-6542, MESITA-6646: a guest sends one bid of MX$200, MX$500 or MX$1,000 (amount in centavos) to bid_config.min_places..max_places places, each active, in MXN, with place_settings.bids on, not closed (places.closed_at null), admin_vouchers_off off and stripe_payments on (MESITA-6588). Copies bid_config onto the bid and sets expires_at = now + (start - floor) / decay + hold_min minutes. Idempotent on (consumer, request_id): answers { ok, bid_id, replay: true }. Answers { ok, bid_id } or { ok: false, code: bad_amount | not_configured | no_places | too_many_places (+max_places) | place_unavailable (+place_ids) | too_few_places (+min_places) | live_bid (+bid_id: the guest already has a live or accepting bid) }. Called by consumer-bid-send. Service role only.';


select cron.unschedule('charge-bid-fees')
where exists (select 1 from cron.job where jobname = 'charge-bid-fees');

select cron.schedule(
  'charge-bid-fees',
  '0 15 * * *',
  $$
  select internal.cron_http_post(
    job := 'charge-bid-fees',
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/cron-bid-fee-charge',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
