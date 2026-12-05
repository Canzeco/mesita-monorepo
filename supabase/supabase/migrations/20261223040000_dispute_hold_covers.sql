-- MESITA-5644 (Genesis A, follow-up of MESITA-5578): a dispute hold always
-- covers the disputed credit.
--
-- Before: wallet_dispute_holds.amount_cents was fixed when the dispute opened
-- and the balance reads subtracted that number. Four cases left it wrong:
--   · opened while an accepted bill held the credit, the hold was too small;
--     the bill cancelled, the disputed credit came back spendable;
--   · a gift taken back later was not held, and a charge.refunded reversal
--     during the hold left the hold at its old size;
--   · opened while the purchase's bonus was pending, the hold counted the
--     pending amount against unrelated available credit until it landed;
--   · the hold's place_id had no foreign key.
--
-- Now the held amount is worked out AT READ TIME, by wallet_balance and
-- wallet_balances, from what stands now. No entry, bill or gift has to
-- remember to recompute it:
--
--   claim      per disputed charge (one, however many dispute rows name it):
--              the face value still standing of its purchases: price plus
--              bonus, less what a refund or a lost dispute already took
--   hold       min(sum of the claims, available + pending): a balance hold,
--              never per-lot tracking, and never more than the guest has
--   pending    the part of the hold that stands on the disputed purchases'
--              own still-pending credit (their bonus). It is held when it
--              lands; until then it takes nothing from available credit
--   spendable  available - what accepted bills hold - (hold - pending part),
--              never below 0
--   held_cents what accepted bills hold plus the hold's available part, the
--              latter capped at what the bills leave: no cent is counted twice
--
-- wallet_dispute_holds.amount_cents stays as a record of what the hold
-- covered when it opened. Nothing reads it for a balance.
--
-- The lost path is finished by the webhook's retry (connect-events.ts): the
-- reversal lowers the claim by what it took, so a hold whose dispute was lost
-- and reversed holds nothing even before its row is ended.
--
-- Additive and idempotent: one foreign key (NOT VALID, then VALIDATE), two
-- new functions, four functions replaced with the same signature.

-- ── The foreign key ────────────────────────────────────────────────────────
-- Like wallet_purchases.place_id: restrict. A hold cascades with its purchase,
-- and a place with purchases cannot be deleted anyway.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.wallet_dispute_holds'::regclass
                    and conname = 'wallet_dispute_holds_place_id_fkey') then
    alter table public.wallet_dispute_holds
      add constraint wallet_dispute_holds_place_id_fkey
      foreign key (place_id) references public.places (id) on delete restrict not valid;
  end if;
end $$;
alter table public.wallet_dispute_holds validate constraint wallet_dispute_holds_place_id_fkey;

comment on column public.wallet_dispute_holds.amount_cents is
  'MESITA-5644: a record of what the hold covered when it opened (credit no accepted bill and no other dispute held). Never read for a balance: wallet_balance works the held amount out from what stands now. 0 on a row written by a close that arrived before its open.';

-- ── What open disputes claim ───────────────────────────────────────────────
-- Per place and currency: the face value still standing of every disputed
-- charge's purchases, and how much of their own credit is still pending.
-- Driven from the guest's open holds, so a guest with none reads no purchase
-- and no entry.

create or replace function public.wallet_dispute_claims(
  p_consumer_id uuid, p_livemode boolean, p_now timestamptz default now(),
  p_place_id uuid default null, p_currency text default null)
 returns table (place_id uuid, currency text, face_cents integer, face_pending_cents integer)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with charges as (
    select distinct dh.place_id, dh.currency, lead.stripe_payment_intent_id as payment_intent
      from public.wallet_dispute_holds dh
      join public.wallet_purchases lead on lead.id = dh.purchase_id
     where dh.consumer_id = p_consumer_id and dh.livemode = p_livemode and dh.status = 'held'
       and (p_place_id is null or dh.place_id = p_place_id)
       and (p_currency is null or dh.currency = p_currency)
  ),
  bought as (
    select c.place_id, c.currency, p.id, p.status,
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0) as standing_cents
      from charges c
      join public.wallet_purchases p
        on p.stripe_payment_intent_id = c.payment_intent
       and p.consumer_id = p_consumer_id and p.place_id = c.place_id
  )
  select b.place_id, b.currency,
         coalesce(sum(case when b.status in ('paid', 'partly_refunded', 'needs_review')
                           then greatest(b.standing_cents - x.reversed_cents, 0) else 0 end), 0)::integer,
         greatest(coalesce(sum(x.pending_cents), 0), 0)::integer
    from bought b
    cross join lateral (
      select coalesce(-sum(e.amount_cents) filter (where e.kind = 'reversal'), 0) as reversed_cents,
             coalesce(sum(e.amount_cents) filter (where e.available_at > p_now), 0) as pending_cents
        from public.wallet_entries e
       where e.purchase_id = b.id
    ) x
   group by b.place_id, b.currency;
$function$;

-- ── The balance reads ──────────────────────────────────────────────────────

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
  c as (
    select coalesce(sum(k.face_cents), 0)::integer as face_cents,
           coalesce(sum(k.face_pending_cents), 0)::integer as face_pending_cents
    from public.wallet_dispute_claims(p_consumer_id, p_livemode, p_now, p_place_id, p_currency) k
  ),
  d as (
    -- The hold, less the part that stands on the disputed purchases' own
    -- pending credit: what it takes from available credit.
    select (t.total_cents - least(c.face_pending_cents, t.total_cents, greatest(e.pending_cents, 0)))::integer as on_available_cents
    from e, c,
         lateral (select least(c.face_cents, greatest(e.available_cents + e.pending_cents, 0)) as total_cents) t
  )
  select e.available_cents, e.pending_cents,
         (h.held_cents + least(d.on_available_cents, greatest(e.available_cents - h.held_cents, 0)))::integer,
         greatest(e.available_cents - h.held_cents - d.on_available_cents, 0)::integer as spendable_cents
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
    select wp.place_id, wp.currency, coalesce(sum(wp.credit_cents), 0)::integer as held_cents
    from public.wallet_payments wp
    where wp.consumer_id = p_consumer_id and wp.livemode = p_livemode
      and wp.status in ('opening', 'open')
    group by wp.place_id, wp.currency
  ),
  j as (
    select coalesce(e.place_id, h.place_id) as place_id, coalesce(e.currency, h.currency) as currency,
           coalesce(e.available_cents, 0) as available_cents, coalesce(e.pending_cents, 0) as pending_cents,
           coalesce(h.held_cents, 0) as bill_cents
    from e full join h on h.place_id = e.place_id and h.currency = e.currency
  )
  select j.place_id, j.currency, j.available_cents, j.pending_cents,
         (j.bill_cents + least(d.on_available_cents, greatest(j.available_cents - j.bill_cents, 0)))::integer,
         greatest(j.available_cents - j.bill_cents - d.on_available_cents, 0)::integer
  from j
  left join public.wallet_dispute_claims(p_consumer_id, p_livemode, p_now) k
         on k.place_id = j.place_id and k.currency = j.currency
  cross join lateral (
    select least(coalesce(k.face_cents, 0), greatest(j.available_cents + j.pending_cents, 0)) as total_cents) t
  cross join lateral (
    select (t.total_cents - least(coalesce(k.face_pending_cents, 0), t.total_cents, greatest(j.pending_cents, 0)))::integer as on_available_cents) d;
$function$;

-- ── What open disputes hold now, beyond the bills ──────────────────────────
-- The guest's credit at the place that open disputes hold and no accepted
-- bill holds: min(the claims, available + pending - the bills' part). The
-- open and the close answer with the change in this number.

create or replace function public.wallet_dispute_held(
  p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_now timestamptz default now())
 returns integer
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select least(
           coalesce((select sum(k.face_cents)
                       from public.wallet_dispute_claims(p_consumer_id, p_livemode, p_now, p_place_id, p_currency) k), 0),
           greatest(b.available_cents + b.pending_cents
                    - coalesce((select sum(wp.credit_cents) from public.wallet_payments wp
                                 where wp.consumer_id = p_consumer_id and wp.place_id = p_place_id
                                   and wp.currency = p_currency and wp.livemode = p_livemode
                                   and wp.status in ('opening', 'open')), 0), 0))::integer
    from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, p_now) b;
$function$;

-- ── A dispute opens ────────────────────────────────────────────────────────
-- As MESITA-5578 (replay-safe by the dispute's id, under wallet_lock); the
-- row no longer decides the amount. held_cents answers what this dispute
-- added to the hold right now.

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
  v_face integer;
  v_before integer;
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

  v_before := public.wallet_dispute_held(v.consumer_id, v.place_id, v.currency, v.livemode, p_now);
  insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, livemode, amount_cents, created_at)
  values (p_dispute_id, v.id, v.consumer_id, v.place_id, v.currency, v.livemode, 0, p_now)
  returning * into h;
  v_amount := greatest(public.wallet_dispute_held(v.consumer_id, v.place_id, v.currency, v.livemode, p_now) - v_before, 0);
  update public.wallet_dispute_holds set amount_cents = v_amount where id = h.id;

  raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', v.id, 'to', 'held',
    'held_cents', v_amount, 'face_cents', v_face);
  return jsonb_build_object('ok', true, 'outcome', 'held', 'held_cents', v_amount, 'face_cents', v_face, 'purchase_id', v.id);
end;
$function$;

-- ── A dispute closes ───────────────────────────────────────────────────────
-- As MESITA-5578; freed_cents answers what the close gave back right now (0
-- after a lost dispute's reversal: the credit is gone, not freed).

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
  v_before integer := 0;
  v_freed integer := 0;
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
    if h.consumer_id is not null then
      v_before := public.wallet_dispute_held(h.consumer_id, h.place_id, h.currency, h.livemode, p_now);
    end if;
    update public.wallet_dispute_holds set status = p_outcome, closed_at = p_now where id = h.id;
    if h.consumer_id is not null then
      v_freed := greatest(v_before - public.wallet_dispute_held(h.consumer_id, h.place_id, h.currency, h.livemode, p_now), 0);
    end if;
    raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', h.purchase_id,
      'from', 'held', 'to', p_outcome, 'freed_cents', v_freed);
    return jsonb_build_object('ok', true, 'outcome', p_outcome, 'freed_cents', v_freed, 'purchase_id', h.purchase_id);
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

revoke all on function public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text) from public, anon, authenticated;
revoke all on function public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.wallet_dispute_hold_open(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.wallet_dispute_hold_close(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text) to service_role;
grant execute on function public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz) to service_role;
grant execute on function public.wallet_dispute_hold_open(text, text, timestamptz) to service_role;
grant execute on function public.wallet_dispute_hold_close(text, text, text, timestamptz) to service_role;

comment on table public.wallet_dispute_holds is
  'MESITA-5578, MESITA-5644: one row per Stripe dispute on a voucher purchase. While status is held, the guest''s credit at the place is held up to the face value still standing of the disputed charge''s purchases; wallet_balance works that out at read time (wallet_dispute_claims), never from amount_cents. A balance hold, not lot tracking: purchase_id names the disputed purchase (a basket''s lead), never which credit is held. Written only by wallet_dispute_hold_open and wallet_dispute_hold_close. EF-only.';
comment on function public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text) is
  'MESITA-5644: what a guest''s open dispute holds claim, per place and currency: the face value still standing of each disputed charge''s purchases (price plus bonus, less reversals and uncovered), once per charge, and how much of those purchases'' own credit is still pending. Read by wallet_balance and wallet_balances.';
comment on function public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz) is
  'MESITA-5644: the guest''s credit at a place that open disputes hold now and no accepted bill holds: min(the claims, available + pending - the bills'' part).';
comment on function public.wallet_dispute_hold_open(text, text, timestamptz) is
  'MESITA-5578, MESITA-5644: charge.dispute.created on a voucher purchase. Writes the hold row under wallet_lock; the held amount is worked out by wallet_balance at read time. held_cents answers what this dispute added to the hold now. One row per dispute id; a replay changes nothing.';
comment on function public.wallet_dispute_hold_close(text, text, text, timestamptz) is
  'MESITA-5578, MESITA-5644: charge.dispute.closed. released (won, warning_closed, charge_refunded) frees the held credit; ended (lost) closes the hold after the refund RPC reversed the credit. freed_cents answers what the close gave back now. A replay changes nothing.';
