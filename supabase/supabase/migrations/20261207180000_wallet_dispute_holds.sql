-- MESITA-5578 (Genesis A6 build task 4): while a voucher purchase is disputed,
-- the guest's credit at that place is held, up to the purchase's face value
-- (price plus bonus), until the dispute closes.
--
-- Before: charge.dispute.created only stamped wallet_purchases.dispute_status
-- (MESITA-5138). Between created and closed the guest could spend all of the
-- credit, so a lost dispute found nothing left to reverse.
--
-- A BALANCE hold, never per-lot tracking: nothing here works out which credit
-- "belongs" to the disputed purchase. One row per Stripe dispute, an amount
-- and a status:
--   held      the dispute is open; amount_cents cannot be spent
--   released  the dispute closed and was not lost; the credit is free again
--   ended     the dispute was lost; the refund RPC's reversal took the credit
--
-- The amount is fixed when the dispute opens: min(what the guest has at the
-- place that is not already held, the purchase's face value still standing).
-- "Already held" is the credit an accepted bill holds (wallet_payments
-- opening/open) and any other open dispute's hold, so every hold stands on
-- its own credit and the sum of holds never passes the balance.
--
-- Read by wallet_balance and wallet_balances: held_cents now counts the open
-- dispute holds too, and spendable_cents is what is left. Every spend path
-- (pay_bill_quote, wallet_send_credit, wallet_open_outside*) reads
-- spendable_cents under wallet_lock, and the hold is written under the same
-- lock, so a spend racing the dispute event sees the hold or is seen by it.
-- The refund RPCs read available_cents, which the hold does not change: a
-- lost dispute's reversal takes held credit.
--
-- Additive and idempotent: one new table, two new functions, two functions
-- replaced with the same signature and the same answer when no hold exists.

create table if not exists public.wallet_dispute_holds (
  id uuid primary key default gen_random_uuid(),
  stripe_dispute_id text not null unique,
  purchase_id uuid not null references public.wallet_purchases (id) on delete cascade,
  consumer_id uuid references public.consumers (id) on delete set null,
  place_id uuid not null,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  livemode boolean not null default false,
  amount_cents integer not null check (amount_cents >= 0),
  status text not null default 'held' check (status in ('held', 'released', 'ended')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint wallet_dispute_holds_closed_chk check ((status = 'held') = (closed_at is null))
);

create index if not exists wallet_dispute_holds_purchase_idx on public.wallet_dispute_holds (purchase_id);
create index if not exists wallet_dispute_holds_guest_idx on public.wallet_dispute_holds (consumer_id, place_id);

alter table public.wallet_dispute_holds enable row level security;
revoke all on table public.wallet_dispute_holds from public, anon, authenticated;
grant all on table public.wallet_dispute_holds to service_role;

comment on table public.wallet_dispute_holds is
  'MESITA-5578: one row per Stripe dispute on a voucher purchase. While status is held, amount_cents of the guest''s credit at the place cannot be spent (wallet_balance counts it in held_cents). A balance hold, not lot tracking: purchase_id names the disputed purchase (a basket''s lead), never which credit is held. Written only by wallet_dispute_hold_open and wallet_dispute_hold_close. EF-only.';
comment on column public.wallet_dispute_holds.amount_cents is
  'Fixed when the dispute opened: min(the guest''s credit at the place not already held, the purchase''s face value still standing). 0 on a row written by a close that arrived before its open.';
comment on column public.wallet_dispute_holds.status is
  'held while the dispute is open; released when it closed and was not lost; ended when it was lost (the refund RPC reversed the credit).';

-- ── The balance reads: held_cents counts open dispute holds ────────────────

create or replace function public.wallet_balance(
  p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_now timestamptz default now())
 returns table (available_cents integer, pending_cents integer, held_cents integer, spendable_cents integer)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with e as (
    select
      coalesce(sum(amount_cents) filter (where available_at <= p_now), 0)::integer as available_cents,
      coalesce(sum(amount_cents) filter (where available_at > p_now), 0)::integer as pending_cents
    from public.wallet_entries
    where consumer_id = p_consumer_id and place_id = p_place_id
      and currency = p_currency and livemode = p_livemode
  ),
  h as (
    select coalesce(sum(credit_cents), 0)::integer as held_cents
    from public.wallet_payments
    where consumer_id = p_consumer_id and place_id = p_place_id
      and currency = p_currency and livemode = p_livemode
      and status in ('opening', 'open')
  ),
  d as (
    select coalesce(sum(amount_cents), 0)::integer as held_cents
    from public.wallet_dispute_holds
    where consumer_id = p_consumer_id and place_id = p_place_id
      and currency = p_currency and livemode = p_livemode
      and status = 'held'
  )
  select e.available_cents, e.pending_cents, h.held_cents + d.held_cents,
         greatest(e.available_cents - h.held_cents - d.held_cents, 0) as spendable_cents
  from e, h, d;
$function$;

create or replace function public.wallet_balances(p_consumer_id uuid, p_livemode boolean, p_now timestamptz default now())
 returns table (place_id uuid, currency text, available_cents integer, pending_cents integer, held_cents integer, spendable_cents integer)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with e as (
    select we.place_id, we.currency,
      coalesce(sum(we.amount_cents) filter (where we.available_at <= p_now), 0)::integer as available_cents,
      coalesce(sum(we.amount_cents) filter (where we.available_at > p_now), 0)::integer as pending_cents
    from public.wallet_entries we
    where we.consumer_id = p_consumer_id and we.livemode = p_livemode
    group by we.place_id, we.currency
  ),
  h as (
    select x.place_id, x.currency, coalesce(sum(x.cents), 0)::integer as held_cents
    from (
      select wp.place_id, wp.currency, wp.credit_cents as cents
        from public.wallet_payments wp
       where wp.consumer_id = p_consumer_id and wp.livemode = p_livemode
         and wp.status in ('opening', 'open')
      union all
      select dh.place_id, dh.currency, dh.amount_cents
        from public.wallet_dispute_holds dh
       where dh.consumer_id = p_consumer_id and dh.livemode = p_livemode
         and dh.status = 'held'
    ) x
    group by x.place_id, x.currency
  )
  select coalesce(e.place_id, h.place_id), coalesce(e.currency, h.currency),
         coalesce(e.available_cents, 0), coalesce(e.pending_cents, 0), coalesce(h.held_cents, 0),
         greatest(coalesce(e.available_cents, 0) - coalesce(h.held_cents, 0), 0)
  from e full join h on h.place_id = e.place_id and h.currency = e.currency;
$function$;

-- ── A dispute opens: the hold ──────────────────────────────────────────────
-- Replay-safe by the dispute's id: a second call changes nothing and answers
-- what the first one wrote. The PaymentIntent names the purchase (a basket's
-- rows share it, MESITA-3841: their face values add up to one hold).

create or replace function public.wallet_dispute_hold_open(
  p_dispute_id text, p_payment_intent text, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v public.wallet_purchases;
  h public.wallet_dispute_holds;
  b record;
  v_face integer;
  v_free integer;
  v_amount integer;
begin
  if coalesce(p_dispute_id, '') = '' or coalesce(p_payment_intent, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- The lead first (a single purchase is its own lead).
  select * into v from public.wallet_purchases
   where stripe_payment_intent_id = p_payment_intent
   order by (basket_lead_id is null) desc, created_at, id
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'outcome', 'no_purchase');
  end if;
  if v.consumer_id is null then
    -- A deleted account: no balance is left to hold.
    return jsonb_build_object('ok', true, 'outcome', 'no_guest', 'purchase_id', v.id);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  select * into h from public.wallet_dispute_holds where stripe_dispute_id = p_dispute_id;
  if found then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'status', h.status,
      'held_cents', case when h.status = 'held' then h.amount_cents else 0 end, 'purchase_id', h.purchase_id);
  end if;

  -- The face value still standing: price plus bonus, less what a refund or
  -- an earlier lost dispute already took (reversed, or recorded uncovered).
  select coalesce(sum(greatest(
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0)
           - coalesce((select -sum(e.amount_cents) from public.wallet_entries e
                        where e.purchase_id = p.id and e.kind = 'reversal'), 0), 0)), 0)::integer
    into v_face
    from public.wallet_purchases p
   where p.stripe_payment_intent_id = p_payment_intent
     and p.consumer_id = v.consumer_id and p.place_id = v.place_id
     and p.status in ('paid', 'partly_refunded', 'needs_review');

  -- What the guest has here that nothing holds yet: available and pending,
  -- less the credit an accepted bill holds and any other open dispute's hold.
  select * into b from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, p_now);
  v_free := greatest(coalesce(b.available_cents, 0) + coalesce(b.pending_cents, 0) - coalesce(b.held_cents, 0), 0);
  v_amount := least(v_free, v_face);

  insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, livemode, amount_cents, created_at)
  values (p_dispute_id, v.id, v.consumer_id, v.place_id, v.currency, v.livemode, v_amount, p_now);

  raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', v.id, 'to', 'held',
    'held_cents', v_amount, 'face_cents', v_face);
  return jsonb_build_object('ok', true, 'outcome', 'held', 'held_cents', v_amount, 'face_cents', v_face, 'purchase_id', v.id);
end;
$function$;

-- ── A dispute closes: the hold is released (not lost) or ended (lost) ──────
-- Replay-safe: a closed hold stays as it closed. Stripe does not order its
-- events, so a close that arrives before its open writes the closed row
-- itself (amount 0); the late open then finds it and holds nothing.

create or replace function public.wallet_dispute_hold_close(
  p_dispute_id text, p_payment_intent text, p_outcome text, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v public.wallet_purchases;
  h public.wallet_dispute_holds;
begin
  if coalesce(p_dispute_id, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_outcome is null or p_outcome not in ('released', 'ended') then
    return jsonb_build_object('ok', false, 'code', 'bad_outcome');
  end if;

  select * into h from public.wallet_dispute_holds where stripe_dispute_id = p_dispute_id;
  if found then
    if h.consumer_id is not null then
      perform public.wallet_lock(h.consumer_id, h.place_id);
    end if;
    select * into h from public.wallet_dispute_holds where id = h.id for update;
    if h.status <> 'held' then
      return jsonb_build_object('ok', true, 'outcome', 'already', 'status', h.status, 'purchase_id', h.purchase_id);
    end if;
    update public.wallet_dispute_holds set status = p_outcome, closed_at = p_now where id = h.id;
    raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', h.purchase_id,
      'from', 'held', 'to', p_outcome, 'held_cents', h.amount_cents);
    return jsonb_build_object('ok', true, 'outcome', p_outcome, 'freed_cents', h.amount_cents, 'purchase_id', h.purchase_id);
  end if;

  -- No hold yet: the close came first.
  if coalesce(p_payment_intent, '') = '' then
    return jsonb_build_object('ok', true, 'outcome', 'no_hold');
  end if;
  select * into v from public.wallet_purchases
   where stripe_payment_intent_id = p_payment_intent
   order by (basket_lead_id is null) desc, created_at, id
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'outcome', 'no_purchase');
  end if;
  if v.consumer_id is null then
    return jsonb_build_object('ok', true, 'outcome', 'no_guest', 'purchase_id', v.id);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, livemode,
                                           amount_cents, status, created_at, closed_at)
  values (p_dispute_id, v.id, v.consumer_id, v.place_id, v.currency, v.livemode, 0, p_outcome, p_now, p_now)
  on conflict (stripe_dispute_id) do nothing;
  if not found then
    -- An open landed between the read and the lock: close that one.
    return public.wallet_dispute_hold_close(p_dispute_id, p_payment_intent, p_outcome, p_now);
  end if;
  return jsonb_build_object('ok', true, 'outcome', p_outcome, 'freed_cents', 0, 'purchase_id', v.id);
end;
$function$;

revoke all on function public.wallet_dispute_hold_open(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.wallet_dispute_hold_close(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_dispute_hold_open(text, text, timestamptz) to service_role;
grant execute on function public.wallet_dispute_hold_close(text, text, text, timestamptz) to service_role;

comment on function public.wallet_dispute_hold_open(text, text, timestamptz) is
  'MESITA-5578: charge.dispute.created on a voucher purchase. Holds min(the guest''s credit at the place not already held, the purchase''s face value still standing) under wallet_lock. One row per dispute id; a replay changes nothing.';
comment on function public.wallet_dispute_hold_close(text, text, text, timestamptz) is
  'MESITA-5578: charge.dispute.closed. released (won, warning_closed, charge_refunded) frees the held credit; ended (lost) closes the hold after the refund RPC reversed the credit. A replay changes nothing.';
