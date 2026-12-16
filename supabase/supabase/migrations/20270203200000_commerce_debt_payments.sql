-- MESITA-7128: the restaurant pays its debt to Mesita, and the Commerce
-- account settles by itself. Dark behind the `commerce_terminate` flag: a
-- payment is opened and a transfer recorded only while it is on. A payment
-- already taken is finished with the flag off too (the sync never reads it).
--
--   commerce_debt_config          what a card payment adds to a debt, per
--                                 country: Stripe's price, and a late charge.
--   commerce_debt_payments        every payment of a debt: a Stripe Checkout on
--                                 Mesita's own account, or a bank transfer a
--                                 person at Mesita saw arrive.
--   commerce_debt_state           what is owed, what a card payment would
--                                 total, and the payment that stands.
--   commerce_debt_payment_open    the one start: reserves the one live payment.
--   commerce_debt_payment_session names its Checkout.
--   commerce_debt_payment_sync    the one writer of what Stripe says: paid,
--                                 available, refunded, disputed, won.
--   commerce_debt_payments_due    the cron's batch.
--   commerce_debt_transfer_record a transfer outside Stripe.
--
-- Stripe's price, read on Stripe's own US price list on 2026-12-16,
-- https://stripe.com/es-us/pricing/local-payment-methods : cards 2.9% +
-- US$0.30, plus 1.5% for an international card, plus 1% when Stripe must
-- convert the currency. Mesita's Stripe account is in the US and a restaurant
-- in Mexico pays with a Mexican card in pesos, so 5.4% + US$0.30. The US$0.30
-- becomes pesos at the day's stored ECB rate (fx_daily_rates).
--
-- Also here: a settled account goes back to payment due when its payment gave
-- the money back (a refund or a dispute: a card can be disputed after the
-- money was released), and a refund already sent to a guest keeps its amount
-- whatever moves later.
--
-- EF-only: RLS on, no policy, client roles hold nothing. Additive.
--
-- Rollback: drop the six functions above and internal.commerce_debt_quote,
--           then the two tables (no payment exists while the flag never was
--           on); re-run commerce_accounts_guard, commerce_refunds_guard and
--           commerce_account_debt_sync of 20270202200000.

-- ── 1. What a card payment adds ────────────────────────────────────────────

create table public.commerce_debt_config (
  country text primary key check (country ~ '^[A-Z]{2}$'),
  currency text not null unique check (currency ~ '^[a-z]{3}$'),
  fee_bps integer check (fee_bps between 0 and 2000),
  fee_fixed_cents integer check (fee_fixed_cents >= 0),
  fee_fixed_currency text,
  fee_source text,
  fee_read_on date,
  late_cents bigint check (late_cents > 0),
  updated_at timestamptz not null default now(),
  -- fx_daily_rates holds only rates from US dollars.
  constraint commerce_debt_config_fixed_currency check (fee_fixed_currency in ('usd', currency)),
  -- A price is whole and says where it was read, or it is not set.
  constraint commerce_debt_config_fee_whole check (
    num_nulls(fee_bps, fee_fixed_cents, fee_fixed_currency, fee_source, fee_read_on) in (0, 5))
);
alter table public.commerce_debt_config enable row level security;
revoke all on table public.commerce_debt_config from public, anon, authenticated;
grant select on table public.commerce_debt_config to service_role;
comment on table public.commerce_debt_config is
  'MESITA-7128: what paying a Commerce debt by card adds, one row per country a place sells in, found by the account''s currency. Configuration, set by a migration. EF-only.';
comment on column public.commerce_debt_config.fee_bps is
  'Stripe''s percentage on the whole charge. Null: the price is not set and no card payment opens (fee_not_set).';
comment on column public.commerce_debt_config.fee_source is
  'The page of Stripe the price was read on, on fee_read_on.';
comment on column public.commerce_debt_config.late_cents is
  'A late charge added to the debt. Null: none. Pato has not set one.';

insert into public.commerce_debt_config (country, currency, fee_bps, fee_fixed_cents, fee_fixed_currency, fee_source, fee_read_on)
values ('MX', 'mxn', 540, 30, 'usd', 'https://stripe.com/es-us/pricing/local-payment-methods', date '2026-12-16');

insert into public.admin_reset_preserve (table_name, reason) values
  ('commerce_debt_config', 'MESITA-7128: Stripe''s price and the late charge per country are configuration, not operational data.')
on conflict (table_name) do nothing;

-- ── 2. The payments ────────────────────────────────────────────────────────

create table public.commerce_debt_payments (
  id uuid primary key default gen_random_uuid(),
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  paid_by text not null check (paid_by in ('owner', 'guarantor', 'transfer')),
  -- Plain uuids on purpose: the record outlives the person's account.
  payer_id uuid,
  recorded_by uuid,
  debt_cents bigint not null check (debt_cents > 0),
  fee_cents bigint not null check (fee_cents >= 0),
  late_cents bigint not null default 0 check (late_cents >= 0),
  total_cents bigint not null generated always as (debt_cents + fee_cents + late_cents) stored,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  livemode boolean not null,
  status text not null default 'open'
    check (status in ('open', 'expired', 'clearing', 'settled', 'needs_review', 'refunded', 'disputed')),
  review_reason text check (review_reason in ('amount_mismatch', 'debt_rose', 'not_owed', 'part_refunded')),
  stripe_checkout_session_id text unique check (length(stripe_checkout_session_id) between 1 and 255),
  stripe_payment_intent_id text unique check (length(stripe_payment_intent_id) between 1 and 255),
  stripe_charge_id text unique check (length(stripe_charge_id) between 1 and 255),
  stripe_dispute_id text check (length(stripe_dispute_id) between 1 and 255),
  dispute_status text check (dispute_status in ('watch', 'open', 'won', 'lost', 'closed')),
  refunded_cents bigint not null default 0 check (refunded_cents >= 0),
  available_on timestamptz,
  settled_currency text check (settled_currency ~ '^[a-z]{3}$'),
  settled_cents bigint,
  stripe_fee_cents bigint,
  settled_rate numeric,
  note text check (length(note) between 1 and 500),
  reference text check (length(reference) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  settled_at timestamptz,
  checked_at timestamptz,
  constraint commerce_debt_payments_transfer_shape check (
    case when paid_by = 'transfer'
         then fee_cents = 0 and status = 'settled' and recorded_by is not null and reference is not null
              and note is not null and payer_id is null and stripe_checkout_session_id is null
         else recorded_by is null and reference is null and note is null end),
  constraint commerce_debt_payments_owner_named check (paid_by <> 'owner' or payer_id is not null),
  constraint commerce_debt_payments_paid check (status in ('open', 'expired') or paid_at is not null),
  constraint commerce_debt_payments_settled check ((status = 'settled') = (settled_at is not null)),
  constraint commerce_debt_payments_review check ((status = 'needs_review') = (review_reason is not null))
);
-- One live payment per account. One in review stops the next start too
-- (commerce_debt_payment_open), outside the index because a second payment
-- that was taken anyway is kept there beside the one that counted.
create unique index commerce_debt_payments_one_live on public.commerce_debt_payments (commerce_account_id)
  where status in ('open', 'clearing', 'settled');
create index commerce_debt_payments_account_idx on public.commerce_debt_payments (commerce_account_id, created_at desc);
alter table public.commerce_debt_payments enable row level security;
revoke all on table public.commerce_debt_payments from public, anon, authenticated;
grant select on table public.commerce_debt_payments to service_role;
comment on table public.commerce_debt_payments is
  'MESITA-7128: every payment of an ended Commerce account''s debt to Mesita: a Stripe Checkout on Mesita''s own account, or a bank transfer staff saw arrive. Written only by its functions. EF-only.';
comment on column public.commerce_debt_payments.paid_by is
  'owner: the place''s owner. guarantor: who signed to answer for it. transfer: a bank transfer outside Stripe, recorded by staff.';
comment on column public.commerce_debt_payments.payer_id is
  'The account that paid. Null for a transfer, and for a guarantor with no account.';
comment on column public.commerce_debt_payments.fee_cents is
  'What was added for Stripe''s fee, worked out from commerce_debt_config. Stripe''s real fee is stripe_fee_cents.';
comment on column public.commerce_debt_payments.status is
  'open: its Checkout waits. expired: nothing was charged. clearing: paid, the money not in Mesita''s hands yet. settled: it is. needs_review: money came that does not settle the debt (review_reason), staff refund it in Stripe. refunded and disputed: the money went back.';
comment on column public.commerce_debt_payments.review_reason is
  'amount_mismatch: Stripe charged another amount, currency or mode. debt_rose: the debt grew past it. not_owed: the debt was already paid or gone. part_refunded: part of it was sent back.';
comment on column public.commerce_debt_payments.dispute_status is
  'watch: the bank only asks, no money moved. open, won, lost: Stripe''s word. closed: the question ended.';
comment on column public.commerce_debt_payments.available_on is
  'The day Stripe says the money is in Mesita''s hands. A forecast until status is settled.';
comment on column public.commerce_debt_payments.settled_cents is
  'The charge in the currency Stripe paid Mesita (settled_currency), before stripe_fee_cents. settled_rate is Stripe''s own exchange rate.';

create or replace function internal.commerce_debt_payments_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.commerce_accounts a
                    where a.id = new.commerce_account_id and a.status <> 'open'
                      and a.owed_currency = new.currency and a.livemode = new.livemode) then
      raise exception 'a debt is paid in its account''s currency and Stripe mode, once the account ended' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.id, new.commerce_account_id, new.paid_by, new.payer_id, new.recorded_by, new.debt_cents, new.fee_cents,
      new.late_cents, new.currency, new.livemode, new.note, new.reference, new.created_at)
     is distinct from
     (old.id, old.commerce_account_id, old.paid_by, old.payer_id, old.recorded_by, old.debt_cents, old.fee_cents,
      old.late_cents, old.currency, old.livemode, old.note, old.reference, old.created_at) then
    raise exception 'what a debt payment is for never changes' using errcode = 'check_violation';
  end if;
  if (old.stripe_checkout_session_id is not null and new.stripe_checkout_session_id is distinct from old.stripe_checkout_session_id)
     or (old.stripe_payment_intent_id is not null and new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id)
     or (old.stripe_charge_id is not null and new.stripe_charge_id is distinct from old.stripe_charge_id)
     or (old.paid_at is not null and new.paid_at is distinct from old.paid_at) then
    raise exception 'a debt payment''s Stripe ids and the moment it was paid are written once' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.commerce_debt_payments_guard() from public, anon, authenticated;
create trigger commerce_debt_payments_guard
  before insert or update on public.commerce_debt_payments
  for each row execute function internal.commerce_debt_payments_guard();
create trigger commerce_debt_payments_refuse_delete
  before delete on public.commerce_debt_payments
  for each row execute function internal.signed_agreements_refuse_delete();
create trigger commerce_debt_payments_refuse_truncate
  before truncate on public.commerce_debt_payments
  for each statement execute function internal.signed_agreements_refuse_delete();

-- ── 3. A settled account whose payment gave the money back ─────────────────

create or replace function internal.commerce_accounts_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_last record;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'a Commerce account is born open' using errcode = 'check_violation';
    end if;
    select a.number, a.status into v_last from public.commerce_accounts a
     where a.place_id = new.place_id order by a.number desc limit 1;
    if found and v_last.status <> 'settled' then
      raise exception 'commerce_account_not_settled: a new Commerce account needs the last one settled (it is %)', v_last.status
        using errcode = 'check_violation';
    end if;
    if new.number <> coalesce(v_last.number, 0) + 1 then
      raise exception 'a place''s Commerce accounts are numbered in order' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.id, new.place_id, new.number, new.opened_at, new.opened_by)
     is distinct from (old.id, old.place_id, old.number, old.opened_at, old.opened_by) then
    raise exception 'a Commerce account''s place, number and opening never change' using errcode = 'check_violation';
  end if;
  if old.terminated_at is not null
     and (new.terminated_at, new.terminated_by, new.terminated_role, new.terminated_note, new.livemode, new.owed_currency)
         is distinct from
         (old.terminated_at, old.terminated_by, old.terminated_role, old.terminated_note, old.livemode, old.owed_currency) then
    raise exception 'a Commerce account''s termination is written once' using errcode = 'check_violation';
  end if;
  -- MESITA-7124: the debt moves only while it is unpaid, and only through
  -- commerce_account_debt_sync.
  if old.terminated_at is not null and new.owed_cents is distinct from old.owed_cents
     and not (old.status in ('payment_due', 'in_collection')
              and coalesce(current_setting('mesita.commerce_debt_sync', true), '') = 'on') then
    raise exception 'what a Commerce account owes changes only through commerce_account_debt_sync, while it is unpaid'
      using errcode = 'check_violation';
  end if;
  if old.settled_at is not null and new.settled_at is distinct from old.settled_at and new.status = 'settled' then
    raise exception 'a Commerce account''s settling is written once' using errcode = 'check_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('open', 'payment_due'), ('open', 'settled'),
       ('payment_due', 'in_collection'), ('in_collection', 'payment_due'),
       ('payment_due', 'clearing'), ('in_collection', 'clearing'),
       ('clearing', 'settled'), ('clearing', 'payment_due'))
     -- MESITA-7124: the guests' banks gave it all back, so nothing is owed.
     and not (new.status = 'settled' and old.status in ('payment_due', 'in_collection') and new.owed_cents = 0)
     -- MESITA-7128: the payment that settled it was refunded or disputed, and
     -- no other payment stands.
     and not (old.status = 'settled' and new.status = 'payment_due'
              and exists (select 1 from public.commerce_debt_payments p
                           where p.commerce_account_id = old.id and p.paid_at is not null
                             and p.status in ('refunded', 'disputed', 'needs_review'))
              and not exists (select 1 from public.commerce_debt_payments p
                               where p.commerce_account_id = old.id and p.status in ('clearing', 'settled'))) then
    raise exception 'a Commerce account never goes from % to %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- ── 4. A refund already sent keeps its amount ──────────────────────────────
-- An account can now go from settled back to payment due, after some guests
-- were paid. What was sent to them stands: neither their refund nor its part
-- of the debt follows the ledger any more.

create or replace function internal.commerce_refunds_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'UPDATE' then
    if (new.id, new.commerce_account_id, new.consumer_id, new.currency, new.livemode, new.created_at)
       is distinct from (old.id, old.commerce_account_id, old.consumer_id, old.currency, old.livemode, old.created_at) then
      raise exception 'a refund''s account, guest and currency never change' using errcode = 'check_violation';
    end if;
    if new.amount_cents = old.amount_cents then
      return new;
    end if;
    if old.payout_id is not null then
      raise exception 'a refund already sent keeps its amount' using errcode = 'check_violation';
    end if;
  end if;
  if exists (select 1 from public.commerce_accounts a
              where a.id = new.commerce_account_id and a.status in ('clearing', 'settled')) then
    raise exception 'the place already paid: its refunds are fixed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

create or replace function public.commerce_account_debt_sync(p_commerce_account_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_sent bigint;
  v_now_owed bigint;
begin
  select * into a from public.commerce_accounts where id = p_commerce_account_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || a.place_id::text, 0));
  select * into a from public.commerce_accounts where id = p_commerce_account_id for update;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'open');
  end if;
  -- MESITA-7128: a refund already sent counts at what was sent.
  select coalesce(sum(r.amount_cents), 0) into v_sent
    from public.commerce_refunds r where r.commerce_account_id = a.id and r.payout_id is not null;
  select v_sent + coalesce(sum(c.amount_cents), 0) into v_now_owed
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
   where not exists (select 1 from public.commerce_refunds r
                      where r.commerce_account_id = a.id and r.payout_id is not null
                        and r.consumer_id is not distinct from c.consumer_id);

  -- The place has paid: the refunds are what it paid for. A guest whose bank
  -- or Stripe gave money back after that is staff's to look at.
  if a.status in ('clearing', 'settled') then
    if v_now_owed <> a.owed_cents then
      perform public.wallet_note_finding('commerce_late_money', 'commerce_account', a.id,
        jsonb_build_object('place_id', a.place_id, 'currency', a.owed_currency,
                           'owed_cents', a.owed_cents, 'guests_credit_cents', v_now_owed));
    end if;
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;

  insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select a.id, c.consumer_id, c.amount_cents, a.owed_currency, a.livemode
    from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
  on conflict on constraint commerce_refunds_one_per_guest
     do update set amount_cents = excluded.amount_cents
     where public.commerce_refunds.amount_cents <> excluded.amount_cents
       and public.commerce_refunds.payout_id is null;
  update public.commerce_refunds r set amount_cents = 0
   where r.commerce_account_id = a.id and r.amount_cents > 0 and r.payout_id is null
     and not exists (select 1 from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
                      where c.consumer_id is not distinct from r.consumer_id);

  if v_now_owed = a.owed_cents then
    return jsonb_build_object('ok', true, 'changed', false, 'status', a.status, 'owed_cents', a.owed_cents);
  end if;
  perform set_config('mesita.commerce_debt_sync', 'on', true);
  update public.commerce_accounts
     set owed_cents = v_now_owed,
         status = case when v_now_owed = 0 then 'settled' else status end,
         settled_at = case when v_now_owed = 0 then now() end
   where id = a.id
  returning * into a;
  perform set_config('mesita.commerce_debt_sync', '', true);
  raise log '[commerce-account] %', jsonb_build_object('commerce_account_id', a.id, 'owed_cents', a.owed_cents, 'status', a.status);
  return jsonb_build_object('ok', true, 'changed', true, 'status', a.status, 'owed_cents', a.owed_cents);
end;
$function$;
comment on function public.commerce_account_debt_sync(uuid) is
  'MESITA-7124: makes an ended account''s refunds, and the debt, what its guests hold now. Unpaid (payment_due, in_collection): a card refund or a lost dispute lowers that guest''s refund and the debt, a late charge raises both, and a debt that reaches 0 settles. Paid (clearing, settled): nothing changes and a commerce_late_money finding is noted. A refund already sent (payout_id) keeps its amount (MESITA-7128). Runs by itself on every late ledger entry. Codes: not_found, open.';

-- ── 5. What a card payment totals ──────────────────────────────────────────

create or replace function internal.commerce_debt_quote(p_debt_cents bigint, p_currency text, p_min_cents bigint)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  c public.commerce_debt_config;
  v_rate numeric := 1;
  v_fixed bigint;
  v_need bigint;
  v_total bigint;
begin
  select * into c from public.commerce_debt_config where currency = p_currency;
  if c.fee_bps is null then
    return jsonb_build_object('ok', false, 'code', 'fee_not_set');
  end if;
  if c.fee_fixed_currency <> p_currency then
    -- Older than 5 days is no rate (fx.ts FX_STALE_DAYS).
    select f.rate into v_rate from public.fx_daily_rates f
     where f.base = 'USD' and f.quote = upper(p_currency) and f.rate_date >= current_date - 5
     order by f.rate_date desc limit 1;
    if v_rate is null then
      return jsonb_build_object('ok', false, 'code', 'fx_unavailable');
    end if;
  end if;
  v_fixed := ceil(c.fee_fixed_cents * v_rate);
  v_need := p_debt_cents + coalesce(c.late_cents, 0);
  -- The least total that leaves v_need after Stripe's fee on that total.
  v_total := ceil((v_need + v_fixed) * 10000::numeric / (10000 - c.fee_bps));
  while v_total - ceil(v_total * c.fee_bps / 10000::numeric) - v_fixed < v_need loop
    v_total := v_total + 1;
  end loop;
  if v_total < coalesce(p_min_cents, 0) then
    return jsonb_build_object('ok', false, 'code', 'below_minimum');
  end if;
  -- Stripe takes at most eight digits on one charge.
  if v_total > 99999999 then
    return jsonb_build_object('ok', false, 'code', 'above_maximum');
  end if;
  return jsonb_build_object('ok', true, 'debt_cents', p_debt_cents, 'late_cents', coalesce(c.late_cents, 0),
                            'fee_cents', v_total - v_need, 'total_cents', v_total);
end;
$function$;
revoke all on function internal.commerce_debt_quote(bigint, text, bigint) from public, anon, authenticated;
comment on function internal.commerce_debt_quote(bigint, text, bigint) is
  'MESITA-7128: what a card payment of a debt totals: the debt, the late charge, and the fee that leaves both whole after Stripe takes its price from the total. Codes: fee_not_set, fx_unavailable, below_minimum, above_maximum.';

create or replace function internal.commerce_debt_payment_json(p public.commerce_debt_payments)
 returns jsonb
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select to_jsonb(p) || jsonb_build_object('short_cents',
    -- What Stripe's real fee left missing of the debt, in the settled currency.
    case when p.settled_cents is not null and p.stripe_fee_cents is not null and (p.settled_rate is not null or p.settled_currency = p.currency)
         then greatest(round((p.debt_cents + p.late_cents) * coalesce(p.settled_rate, 1)) - (p.settled_cents - p.stripe_fee_cents), 0) end);
$function$;
revoke all on function internal.commerce_debt_payment_json(public.commerce_debt_payments) from public, anon, authenticated;

create or replace function public.commerce_debt_state(p_commerce_account_id uuid, p_min_cents bigint default 0)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
begin
  select * into a from public.commerce_accounts where id = p_commerce_account_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- The one that counts, else the one staff must look at, else the newest.
  select x.* into p from public.commerce_debt_payments x
   where x.commerce_account_id = a.id
   order by (x.status in ('clearing', 'settled')) desc, (x.status = 'needs_review') desc, x.created_at desc, x.id
   limit 1;
  return jsonb_build_object(
    'ok', true,
    'commerce_account_id', a.id,
    'status', a.status,
    'owed_cents', a.owed_cents,
    'currency', a.owed_currency,
    'quote', case when a.status in ('payment_due', 'in_collection')
                  then internal.commerce_debt_quote(a.owed_cents, a.owed_currency, p_min_cents) end,
    'payment', case when p.id is not null then internal.commerce_debt_payment_json(p) end);
end;
$function$;
revoke all on function public.commerce_debt_state(uuid, bigint) from public, anon, authenticated;
grant execute on function public.commerce_debt_state(uuid, bigint) to service_role;
comment on function public.commerce_debt_state(uuid, bigint) is
  'MESITA-7128: an ended account''s debt, the total of a card payment of it now (quote, while it is unpaid) and the payment that stands (payment.status, payment.available_on). Codes: no_account. Writes nothing.';

-- ── 6. Opening a payment ───────────────────────────────────────────────────

create or replace function public.commerce_debt_payment_open(
  p_place_id uuid,
  p_commerce_account_id uuid,
  p_paid_by text,
  p_payer_id uuid,
  p_livemode boolean,
  p_min_cents bigint default 0
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_quote jsonb;
  v_late bigint;
begin
  if p_place_id is null or p_commerce_account_id is null or p_livemode is null
     or p_paid_by is null or p_paid_by not in ('owner', 'guarantor') or (p_paid_by = 'owner' and p_payer_id is null) then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  if p_paid_by = 'owner' and internal.place_owner(p_place_id) is distinct from p_payer_id then
    return jsonb_build_object('ok', false, 'code', 'owner_only');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  if a.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'other_mode');
  end if;
  -- The debt is what the guests hold now, never what a screen says.
  perform public.commerce_account_debt_sync(a.id);
  select * into a from public.commerce_accounts where id = a.id;
  if a.status not in ('payment_due', 'in_collection') then
    return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
  end if;
  if exists (select 1 from public.commerce_debt_payments x where x.commerce_account_id = a.id and x.status = 'needs_review') then
    return jsonb_build_object('ok', false, 'code', 'payment_in_review');
  end if;

  select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
  select * into p from public.commerce_debt_payments x
   where x.commerce_account_id = a.id and x.status = 'open' for update;
  if found then
    if p.stripe_checkout_session_id is null then
      -- Its start is between this row and Stripe's answer, or died there.
      if p.created_at > now() - interval '2 minutes' then
        return jsonb_build_object('ok', false, 'code', 'in_progress');
      end if;
      update public.commerce_debt_payments set status = 'expired', updated_at = now() where id = p.id;
    elsif p.paid_by = p_paid_by and p.payer_id is not distinct from p_payer_id and p.debt_cents = a.owed_cents
          and p.late_cents = coalesce(v_late, 0) then
      return jsonb_build_object('ok', true, 'result', 'resume', 'payment', internal.commerce_debt_payment_json(p));
    else
      -- The debt moved, or another person pays: its Checkout ends first.
      return jsonb_build_object('ok', true, 'result', 'replace', 'payment', internal.commerce_debt_payment_json(p));
    end if;
  end if;
  v_quote := internal.commerce_debt_quote(a.owed_cents, a.owed_currency, p_min_cents);
  if (v_quote ->> 'ok') is distinct from 'true' then
    return v_quote;
  end if;

  insert into public.commerce_debt_payments (commerce_account_id, paid_by, payer_id, debt_cents, fee_cents, late_cents, currency, livemode)
  values (a.id, p_paid_by, p_payer_id, a.owed_cents, (v_quote ->> 'fee_cents')::bigint, (v_quote ->> 'late_cents')::bigint,
          a.owed_currency, a.livemode)
  returning * into p;
  raise log '[commerce-debt] %', jsonb_build_object('opened', p.id, 'commerce_account_id', a.id, 'paid_by', p.paid_by,
                                                    'debt_cents', p.debt_cents, 'total_cents', p.total_cents);
  return jsonb_build_object('ok', true, 'result', 'opened', 'payment', internal.commerce_debt_payment_json(p));
end;
$function$;
revoke all on function public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint) from public, anon, authenticated;
grant execute on function public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint) to service_role;
comment on function public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint) is
  'MESITA-7128: reserves the one live payment of a debt, under the place''s money lock and after a debt sync; the caller opens its Checkout. result opened (a new row), resume (the same person''s open Checkout for the same debt) or replace (end that Checkout at Stripe, then call again). An owner is checked here; who a guarantor is, is the caller''s to prove. Codes: bad_request, not_available (the flag), owner_only, no_account, not_ended, other_mode, already_paid, payment_in_review, in_progress, fee_not_set, fx_unavailable, below_minimum, above_maximum. Caller: _shared/business/commerce-debt.ts startDebtCheckout.';

create or replace function public.commerce_debt_payment_session(p_payment_id uuid, p_session_id text)
 returns boolean
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with named as (
    update public.commerce_debt_payments set stripe_checkout_session_id = p_session_id, updated_at = now()
     where id = p_payment_id and status = 'open' and stripe_checkout_session_id is null
    returning 1)
  select exists (select 1 from named);
$function$;
revoke all on function public.commerce_debt_payment_session(uuid, text) from public, anon, authenticated;
grant execute on function public.commerce_debt_payment_session(uuid, text) to service_role;
comment on function public.commerce_debt_payment_session(uuid, text) is
  'MESITA-7128: names an open payment''s Checkout, once. False: the payment is no longer open, so the Checkout must be ended.';

-- ── 7. What Stripe says ────────────────────────────────────────────────────

create or replace function public.commerce_debt_payment_sync(p_payment_id uuid, p_stripe jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_was text;
  v_to text;
  v_why text;
  v_dispute_id text := p_stripe -> 'dispute' ->> 'id';
  v_dispute text := p_stripe -> 'dispute' ->> 'status';
  v_refunded bigint;
  v_bal jsonb := case when jsonb_typeof(p_stripe -> 'balance') = 'object' then p_stripe -> 'balance' end;
  v_drop text;
begin
  select * into p from public.commerce_debt_payments where id = p_payment_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if p.paid_by = 'transfer' or p_stripe is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into a from public.commerce_accounts where id = p.commerce_account_id;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || a.place_id::text, 0));
  select * into a from public.commerce_accounts where id = a.id for update;
  select * into p from public.commerce_debt_payments where id = p_payment_id for update;
  v_was := p.status;

  if coalesce((p_stripe ->> 'paid')::boolean, false) is not true then
    if p.status = 'open' then
      update public.commerce_debt_payments
         set status = case when p_stripe ->> 'session' = 'expired' then 'expired' else status end,
             checked_at = now(), updated_at = now()
       where id = p.id returning * into p;
    end if;
    return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'account_status', a.status);
  end if;

  -- Two answers may land out of order. A dispute only moves forward, and
  -- money sent back never comes back.
  if p.stripe_dispute_id is not null and (
       v_dispute_id is null
       or (v_dispute_id = p.stripe_dispute_id
           and array_position(array['watch', 'open'], v_dispute) is not null
           and coalesce(array_position(array['watch', 'open'], p.dispute_status), 3) > array_position(array['watch', 'open'], v_dispute))) then
    v_dispute_id := p.stripe_dispute_id;
    v_dispute := p.dispute_status;
  end if;
  v_refunded := greatest(coalesce((p_stripe ->> 'refunded_cents')::bigint, 0), p.refunded_cents);

  -- All of what was charged went back, whatever was charged.
  if v_refunded > 0 and v_refunded >= coalesce((p_stripe ->> 'amount_cents')::bigint, p.total_cents) then
    v_to := 'refunded';
  elsif v_dispute in ('open', 'lost') then
    v_to := 'disputed';
  elsif (p_stripe ->> 'amount_cents')::bigint is distinct from p.total_cents
        or lower(p_stripe ->> 'currency') is distinct from p.currency
        or (p_stripe ->> 'livemode')::boolean is distinct from p.livemode then
    v_to := 'needs_review';
    v_why := 'amount_mismatch';
  elsif p.status in ('clearing', 'settled') then
    -- Sending back what was paid over the debt leaves the debt whole.
    if v_refunded > p.debt_cents - a.owed_cents then
      v_to := 'needs_review';
      v_why := 'part_refunded';
    else
      v_to := p.status;
    end if;
  else
    -- It comes in now: the debt it must cover is the debt of now.
    perform public.commerce_account_debt_sync(a.id);
    select * into a from public.commerce_accounts where id = a.id;
    v_to := 'needs_review';
    if a.status not in ('payment_due', 'in_collection') then
      v_why := 'not_owed';
    elsif p.debt_cents < a.owed_cents then
      v_why := 'debt_rose';
    elsif v_refunded > p.debt_cents - a.owed_cents then
      v_why := 'part_refunded';
    else
      v_to := 'clearing';
    end if;
  end if;

  if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
    -- Another Checkout of this debt still open has nothing left to pay.
    update public.commerce_debt_payments set status = 'expired', updated_at = now()
     where commerce_account_id = a.id and status = 'open' and id <> p.id
    returning stripe_checkout_session_id into v_drop;
  end if;

  update public.commerce_debt_payments set
    status = v_to,
    review_reason = v_why,
    stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_stripe ->> 'session_id'),
    stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_stripe ->> 'payment_intent'),
    stripe_charge_id = coalesce(stripe_charge_id, p_stripe ->> 'charge'),
    stripe_dispute_id = v_dispute_id,
    dispute_status = v_dispute,
    refunded_cents = v_refunded,
    paid_at = coalesce(paid_at, now()),
    settled_at = case when v_to = 'settled' then settled_at end,
    available_on = coalesce((v_bal ->> 'available_on')::timestamptz, available_on),
    settled_currency = coalesce(v_bal ->> 'currency', settled_currency),
    settled_cents = coalesce((v_bal ->> 'amount_cents')::bigint, settled_cents),
    stripe_fee_cents = coalesce((v_bal ->> 'fee_cents')::bigint, stripe_fee_cents),
    settled_rate = coalesce((v_bal ->> 'rate')::numeric, settled_rate),
    checked_at = now(),
    updated_at = now()
  where id = p.id returning * into p;

  if v_to = 'clearing' and v_was not in ('clearing', 'settled') then
    update public.commerce_accounts set status = 'clearing' where id = a.id returning * into a;
    if p.debt_cents > a.owed_cents then
      perform public.wallet_note_finding('commerce_debt_overpaid', 'commerce_debt_payment', p.id,
        jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.debt_cents, 'owed_cents', a.owed_cents));
    end if;
  elsif v_was in ('clearing', 'settled') and v_to not in ('clearing', 'settled') then
    update public.commerce_accounts set status = 'payment_due', settled_at = null where id = a.id;
    perform public.commerce_account_debt_sync(a.id);
    select * into a from public.commerce_accounts where id = a.id;
  end if;
  if v_to = 'needs_review' then
    perform public.wallet_note_finding('commerce_debt_review', 'commerce_debt_payment', p.id,
      jsonb_build_object('place_id', a.place_id, 'why', v_why, 'currency', p.currency, 'paid_cents', p.total_cents, 'owed_cents', a.owed_cents));
  elsif v_to = 'disputed' and v_was <> 'disputed' then
    perform public.wallet_note_finding('commerce_debt_disputed', 'commerce_debt_payment', p.id,
      jsonb_build_object('place_id', a.place_id, 'currency', p.currency, 'paid_cents', p.total_cents));
  end if;

  -- Settled only when Stripe says the money is available now.
  if v_to = 'clearing' and coalesce((v_bal ->> 'available')::boolean, false) then
    update public.commerce_debt_payments set status = 'settled', settled_at = now() where id = p.id returning * into p;
    update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
  end if;

  if p.status <> v_was then
    raise log '[commerce-debt] %', jsonb_build_object('payment', p.id, 'commerce_account_id', a.id, 'from', v_was,
                                                      'to', p.status, 'why', p.review_reason, 'account', a.status);
  end if;
  return jsonb_build_object('ok', true, 'changed', p.status <> v_was, 'status', p.status, 'review_reason', p.review_reason,
                            'account_status', a.status, 'available_on', p.available_on, 'drop_session', v_drop);
end;
$function$;
revoke all on function public.commerce_debt_payment_sync(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.commerce_debt_payment_sync(uuid, jsonb) to service_role;
comment on function public.commerce_debt_payment_sync(uuid, jsonb) is
  'MESITA-7128: writes what Stripe says now of one debt payment, and moves its account: paid and covering the debt of now, clearing; available, settled; refunded or disputed, back to payment_due, from settled too; a won dispute brings it back. Paid and not covering it: needs_review, the account stays unpaid, a commerce_debt_review finding. Any event, any number of times, in any order, gives the same end. Never reads the flag. p_stripe: {session_id, session, paid, amount_cents, currency, livemode, payment_intent, charge, refunded_cents, dispute: {id, status}, balance: {available, available_on, currency, amount_cents, fee_cents, rate}}. drop_session: another Checkout to end. Codes: not_found, bad_request. Caller: _shared/business/commerce-debt-sync.ts.';

create or replace function public.commerce_debt_payments_due(p_livemode boolean, p_limit integer)
 returns setof public.commerce_debt_payments
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  update public.commerce_debt_payments set checked_at = now()
   where id in (
     select x.id from public.commerce_debt_payments x
      where x.livemode = p_livemode and x.paid_by <> 'transfer'
        and (x.status in ('open', 'clearing', 'needs_review') or x.dispute_status in ('watch', 'open'))
      order by x.checked_at nulls first, x.id
      limit least(greatest(p_limit, 0), 100)
        for update skip locked)
  returning *;
$function$;
revoke all on function public.commerce_debt_payments_due(boolean, integer) from public, anon, authenticated;
grant execute on function public.commerce_debt_payments_due(boolean, integer) to service_role;
comment on function public.commerce_debt_payments_due(boolean, integer) is
  'MESITA-7128: the debt payments Stripe may have news of, the longest unread first, each marked read. Caller: cron-wallet-settle.';

-- ── 8. A transfer outside Stripe ───────────────────────────────────────────

create or replace function public.commerce_debt_transfer_record(
  p_place_id uuid,
  p_commerce_account_id uuid,
  p_amount_cents bigint,
  p_reference text,
  p_note text,
  p_livemode boolean,
  p_by uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  p public.commerce_debt_payments;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_late bigint;
begin
  if p_place_id is null or p_commerce_account_id is null or p_amount_cents is null or p_livemode is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if not coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  if a.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'other_mode');
  end if;
  perform public.commerce_account_debt_sync(a.id);
  select * into a from public.commerce_accounts where id = a.id;
  if a.status not in ('payment_due', 'in_collection') then
    select * into p from public.commerce_debt_payments x
     where x.commerce_account_id = a.id and x.status = 'settled' and x.paid_by = 'transfer' and x.reference = v_reference;
    if found then
      return jsonb_build_object('ok', true, 'already', true, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
    end if;
    return jsonb_build_object('ok', false, 'code', 'already_paid', 'status', a.status);
  end if;
  select * into p from public.commerce_debt_payments x
   where x.commerce_account_id = a.id and x.status in ('open', 'needs_review')
   order by (x.status = 'needs_review') desc limit 1;
  if found then
    return jsonb_build_object('ok', false, 'code', case p.status when 'open' then 'payment_open' else 'payment_in_review' end,
                              'payment', internal.commerce_debt_payment_json(p));
  end if;
  select c.late_cents into v_late from public.commerce_debt_config c where c.currency = a.owed_currency;
  v_late := coalesce(v_late, 0);
  if p_amount_cents <> a.owed_cents + v_late then
    return jsonb_build_object('ok', false, 'code', 'amount_mismatch', 'owed_cents', a.owed_cents + v_late, 'currency', a.owed_currency);
  end if;

  insert into public.commerce_debt_payments (commerce_account_id, paid_by, recorded_by, debt_cents, fee_cents, late_cents,
                                             currency, livemode, status, note, reference, paid_at, settled_at)
  values (a.id, 'transfer', p_by, a.owed_cents, 0, v_late, a.owed_currency, a.livemode, 'settled', v_note, v_reference, now(), now())
  returning * into p;
  -- A person saw the money: it clears and settles in one step.
  update public.commerce_accounts set status = 'clearing' where id = a.id;
  update public.commerce_accounts set status = 'settled', settled_at = now() where id = a.id returning * into a;
  raise log '[commerce-debt] %', jsonb_build_object('transfer', p.id, 'commerce_account_id', a.id, 'debt_cents', p.debt_cents, 'by', p_by);
  return jsonb_build_object('ok', true, 'already', false, 'status', a.status, 'payment', internal.commerce_debt_payment_json(p));
end;
$function$;
revoke all on function public.commerce_debt_transfer_record(uuid, uuid, bigint, text, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.commerce_debt_transfer_record(uuid, uuid, bigint, text, text, boolean, uuid) to service_role;
comment on function public.commerce_debt_transfer_record(uuid, uuid, bigint, text, text, boolean, uuid) is
  'MESITA-7128: a debt paid by bank transfer, recorded by staff who saw the money: the whole debt, no card fee, settled at once, never undone. The same reference again answers the stored one. Codes: bad_request, reference_required, note_required, not_available (the flag), no_account, not_ended, other_mode, already_paid, payment_open (a Checkout waits: end it first), payment_in_review, amount_mismatch (with owed_cents). Caller: admin-commerce-debt-transfer.';
