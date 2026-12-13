-- MESITA-6725 — Mesita's fee is 5% on vouchers and on card bills, 10% on
-- bids, all billed monthly to the place's card (Pato, 2026-12-11, on
-- MESITA-6699: "manten un sistema simetrico": one path for every country;
-- money_config.collect_fee stays off for good, no charge carries an
-- application fee).
--
--   1. cashback_defaults: the voucher fee 0 → 500 (5%), its default and its
--      lock with it (the twin of money.ts MESITA_FEE_BPS_VOUCHER).
--   2. pay_bill_accept_card: re-created from 20270130160000 with one change,
--      the row's application_fee_cents = 5% of the card part of the bill,
--      never of the tip and never of the credit part (money.ts
--      MESITA_FEE_BPS_BILL). A bill paid with credit or at the table opens
--      no card row, so it carries no fee.
--   3. mesita_fee_since(): 2026-12-13 00:00 UTC (money.ts MESITA_FEE_SINCE).
--      A voucher or card bill row opened before it is never billed, whatever
--      it stored (rows from before MESITA-6645 stored 5% under a fee nobody
--      billed; rows since stored 0).
--   4. place_fee_payment_lines + place_fee_payment_owed: each card bill row
--      in at most one monthly charge, the twin of place_bid_fee_lines.
--   5. The monthly statement (place_bid_fee_statement_open, _due, _summary)
--      now sums every fee a place owes: its bids' 10%, its vouchers' 5%
--      and its card bills' 5%, each row's stored fee less the share
--      refunded. The charge takes the place's currency, and Stripe's
--      minimum is MX$10 in pesos, 50 of the hundredths elsewhere (as
--      pay_bill_accept_card). The names keep "bid" (renaming is a contract
--      drop for no gain); the pause rule is unchanged.
--
-- Nothing here charges a card: the cron stays behind `bid_fee_charge`.
--
-- Revert: in a forward migration, set the three cashback_defaults columns
-- back to 0 with the 0 check, re-run pay_bill_accept_card and the three
-- statement functions of 20270130160000 / 20270130150000, and drop
-- place_fee_payment_lines, place_fee_payment_owed and mesita_fee_since.

-- ━━━ 1. The voucher fee is 5% ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.cashback_defaults drop constraint if exists cashback_defaults_fee_locked_check;
update public.cashback_defaults
   set voucher_fee_min_bps = 500, voucher_fee_bps = 500, voucher_fee_max_bps = 500
 where voucher_fee_min_bps <> 500 or voucher_fee_bps <> 500 or voucher_fee_max_bps <> 500;
alter table public.cashback_defaults alter column voucher_fee_min_bps set default 500;
alter table public.cashback_defaults alter column voucher_fee_bps set default 500;
alter table public.cashback_defaults alter column voucher_fee_max_bps set default 500;
alter table public.cashback_defaults add constraint cashback_defaults_fee_locked_check
  check (voucher_fee_min_bps = 500 and voucher_fee_bps = 500 and voucher_fee_max_bps = 500);

-- ━━━ 3. Since when vouchers and bills owe a fee ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.mesita_fee_since()
 returns timestamptz
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  -- The twin of money.ts MESITA_FEE_SINCE. Every row opened between
  -- MESITA-6645 (0%, 2026-12-10) and this deploy stored 0, so a day early
  -- bills nothing extra.
  select '2026-12-13T00:00:00Z'::timestamptz
$function$;
revoke all on function public.mesita_fee_since() from public, anon, authenticated;
grant execute on function public.mesita_fee_since() to service_role;
comment on function public.mesita_fee_since() is
  'MESITA-6725: the instant Mesita''s 5% on vouchers and card bills started. The monthly statement bills a voucher or card bill row only when it was created at or after it; bids are billed whenever paid.';

-- ━━━ 4. A card bill row in at most one charge ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.place_fee_payment_lines (
  payment_id uuid primary key references public.wallet_payments(id) on delete restrict,
  charge_id uuid not null references public.place_bid_fee_charges(id) on delete cascade,
  fee_cents integer not null check (fee_cents >= 0)
);
create index if not exists place_fee_payment_lines_charge on public.place_fee_payment_lines (charge_id);
alter table public.place_fee_payment_lines enable row level security;
revoke all on public.place_fee_payment_lines from public, anon, authenticated;
comment on table public.place_fee_payment_lines is
  'MESITA-6725: each card bill payment (wallet_payments, part card) in at most one monthly fee charge, with the fee it owed when the charge was cut. The twin of place_bid_fee_lines. EF-only.';

-- What a card bill row owes Mesita: its stored fee less the share refunded
-- (wallet_refund_payment keeps fee_refunded_cents, a lost dispute included).
-- Rows still opening, failed or under review are never owed.
create or replace function public.place_fee_payment_owed(p wallet_payments)
 returns integer
 language sql
 immutable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select case
    when p.status not in ('paid', 'partly_refunded', 'refunded') then 0
    else greatest(coalesce(p.application_fee_cents, 0) - coalesce(p.fee_refunded_cents, 0), 0)
  end
$function$;
revoke all on function public.place_fee_payment_owed(wallet_payments) from public, anon, authenticated;
grant execute on function public.place_fee_payment_owed(wallet_payments) to service_role;

-- ━━━ 5. The monthly statement sums every fee ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The purchase rows a statement may bill: a bid whenever paid; a voucher
-- only when opened since the 5% began.
create or replace function public.place_fee_purchase_billable(p wallet_purchases)
 returns boolean
 language sql
 stable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select p.fee_collected = 'invoice'
     and (p.voucher = 'bid' or p.created_at >= public.mesita_fee_since())
$function$;
revoke all on function public.place_fee_purchase_billable(wallet_purchases) from public, anon, authenticated;
grant execute on function public.place_fee_purchase_billable(wallet_purchases) to service_role;

-- The bill rows: a card part, paid through Mesita, opened since the 5% began.
create or replace function public.place_fee_payment_billable(p wallet_payments)
 returns boolean
 language sql
 stable
 set search_path to pg_catalog, public, pg_temp
as $function$
  select p.part = 'card' and p.fee_collected = 'invoice' and p.created_at >= public.mesita_fee_since()
$function$;
revoke all on function public.place_fee_payment_billable(wallet_payments) from public, anon, authenticated;
grant execute on function public.place_fee_payment_billable(wallet_payments) to service_role;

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
  v_currency text;
  v_min integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('place_bid_fee:' || p_place_id::text || ':' || p_livemode::text));
  select * into v_open from public.place_bid_fee_charges
   where place_id = p_place_id and livemode = p_livemode and status <> 'paid';
  if found then
    return jsonb_build_object('ok', true, 'charge', to_jsonb(v_open), 'cut', false);
  end if;
  select coalesce(lower(currency), 'mxn') into v_currency from public.places where id = p_place_id;
  v_currency := coalesce(v_currency, 'mxn');
  -- Stripe's minimum charge: p_min_cents (MX$10) in pesos, 50 of the
  -- hundredths elsewhere.
  v_min := greatest(case v_currency when 'mxn' then p_min_cents else 50 end, 1);
  select coalesce((
    select sum(public.place_bid_fee_owed(w))
      from public.wallet_purchases w
     where w.place_id = p_place_id and w.livemode = p_livemode and public.place_fee_purchase_billable(w)
       and w.paid_at < p_before
       and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id)), 0)
  + coalesce((
    select sum(public.place_fee_payment_owed(x))
      from public.wallet_payments x
     where x.place_id = p_place_id and x.livemode = p_livemode and public.place_fee_payment_billable(x)
       and x.paid_at < p_before
       and not exists (select 1 from public.place_fee_payment_lines l where l.payment_id = x.id)), 0)
  into v_total;
  if v_total < v_min then
    return jsonb_build_object('ok', true, 'charge', null, 'owed_cents', v_total, 'cut', false);
  end if;
  insert into public.place_bid_fee_charges (place_id, livemode, currency, amount_cents, cut_before)
  values (p_place_id, p_livemode, v_currency, v_total, p_before)
  returning id into v_id;
  insert into public.place_bid_fee_lines (purchase_id, charge_id, fee_cents)
  select w.id, v_id, public.place_bid_fee_owed(w)
    from public.wallet_purchases w
   where w.place_id = p_place_id and w.livemode = p_livemode and public.place_fee_purchase_billable(w)
     and w.paid_at < p_before
     and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id);
  insert into public.place_fee_payment_lines (payment_id, charge_id, fee_cents)
  select x.id, v_id, public.place_fee_payment_owed(x)
    from public.wallet_payments x
   where x.place_id = p_place_id and x.livemode = p_livemode and public.place_fee_payment_billable(x)
     and x.paid_at < p_before
     and not exists (select 1 from public.place_fee_payment_lines l where l.payment_id = x.id);
  select * into v_open from public.place_bid_fee_charges where id = v_id;
  return jsonb_build_object('ok', true, 'charge', to_jsonb(v_open), 'cut', true);
end
$function$;
revoke all on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) to service_role;
comment on function public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer) is
  'MESITA-6648, MESITA-6725: the place''s unpaid fee charge in that mode if there is one; else cuts a new one, in the place''s currency, from every unstated row paid before p_before: bids (10%), vouchers (5%) and card bills (5%) opened since mesita_fee_since(), each row''s stored fee less the share refunded, when the total reaches Stripe''s minimum (p_min_cents in pesos, 50 elsewhere). Atomic under a per-place lock.';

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
   where w.livemode = p_livemode and public.place_fee_purchase_billable(w)
     and coalesce(w.application_fee_cents, 0) > 0
     and w.paid_at < p_before and w.place_id is not null
     and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id)
  union
  select x.place_id from public.wallet_payments x
   where x.livemode = p_livemode and public.place_fee_payment_billable(x)
     and coalesce(x.application_fee_cents, 0) > 0
     and x.paid_at < p_before
     and not exists (select 1 from public.place_fee_payment_lines l where l.payment_id = x.id)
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
       where w.place_id = p_place_id and w.livemode = p_livemode and public.place_fee_purchase_billable(w)
         and not exists (select 1 from public.place_bid_fee_lines l where l.purchase_id = w.id))
      + (
      select coalesce(sum(public.place_fee_payment_owed(x)), 0)
        from public.wallet_payments x
       where x.place_id = p_place_id and x.livemode = p_livemode and public.place_fee_payment_billable(x)
         and not exists (select 1 from public.place_fee_payment_lines l where l.payment_id = x.id)),
    'currency', (select coalesce(lower(p.currency), 'mxn') from public.places p where p.id = p_place_id),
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

comment on table public.place_bid_fee_charges is
  'MESITA-6648, MESITA-6725: one monthly charge of every Mesita fee a place owes (10% on bids, 5% on vouchers and card bills), on Mesita''s own Stripe account, in the place''s currency. pending -> paid, or failed / no_card (the place takes no new bid until it is paid). At most one unpaid per place and mode. EF-only.';

-- ━━━ 2. A card bill's fee is 5% of its card part ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.pay_bill_accept_card(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_stripe_account text,
  p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_read_at timestamptz;
  b public.pay_bills;
  q jsonb;
  w public.wallet_payments;
  v_credit integer;
  v_outside_bill integer;
  v_charge integer;
  v_min integer;
  v_label text;
  v_payment uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_stripe_account is null or p_stripe_account !~ '^acct_' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  perform public.pay_bill_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, b.place_id);
  -- MESITA-6600: the wallet is read at the clock, as pay_bill_accept does.
  v_read_at := greatest(p_now, clock_timestamp());
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id,
      'tender', b.tender);
  end if;
  if b.status = 'accepted' then
    -- The same Pay again (a double tap, a lost answer): the same row, so the
    -- EF reaches the same PaymentIntent through the same idempotency key.
    if b.tender = 'card' and b.version = p_version then
      select * into w from public.wallet_payments
       where consumer_id = b.consumer_id and request_id = public.pay_bill_card_request(b.id, b.version);
      return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id, 'status', 'charging',
        'payment_id', w.id, 'version', b.version, 'charge_cents', b.card_cents, 'credit_cents', b.credit_cents,
        'currency', b.currency, 'stripe_account', w.stripe_account_id, 'payment_intent_id', w.stripe_payment_intent_id,
        'payment_status', w.status);
    end if;
    return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', b.end_reason);
  end if;
  if b.tender is not null then
    return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', b.end_reason);
  end if;
  if b.ended_by is not null or b.left_by is not null or b.not_mine then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.status <> 'sent' then return jsonb_build_object('ok', false, 'code', b.status); end if;
  if b.deadline_at <= p_now then return jsonb_build_object('ok', false, 'code', 'ended'); end if;
  if b.version is distinct from p_version then
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version);
  end if;

  -- THE SWITCH: Mesita Payments (pay_cards) On, Pay Bill not paused by
  -- Mesita, Accept Stripe Payments not Off, and this very account charging
  -- for this place in this universe. Off for every place today.
  if not exists (select 1 from public.place_settings s
                  where s.place_id = b.place_id and s.pay_cards
                    and not coalesce(s.admin_pay_off, false) and coalesce(s.stripe_payments, true)
                    and coalesce(s.cash_payments, true)) then
    return jsonb_build_object('ok', false, 'code', 'card_off');
  end if;
  if not exists (select 1 from public.place_payment_accounts a
                  where a.place_id = b.place_id and a.stripe_account_id = p_stripe_account
                    and a.charges_enabled and a.livemode = b.livemode) then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- The waiter already took this bill outside (their Receive came first):
  -- a card now would charge the guest twice.
  if b.received_version is not distinct from b.version then
    return jsonb_build_object('ok', false, 'code', 'received');
  end if;

  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, v_read_at);
  if q is distinct from b.quote then
    update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version + 1);
  end if;

  -- One live ticket per guest. Unlike a credit or cash Pay, a card Pay ends
  -- no other bill: any other accepted one refuses.
  if exists (select 1 from public.pay_bills
              where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id) then
    return jsonb_build_object('ok', false, 'code', 'too_many_open');
  end if;

  v_credit := (q->>'credit_cents')::integer;
  v_outside_bill := (q->>'outside_bill_cents')::integer;
  v_charge := v_outside_bill + b.tip_cents;
  if v_charge <= 0 then
    -- Credit covers it all: the plain Pay (pay_bill_accept) is the way.
    return jsonb_build_object('ok', false, 'code', 'nothing_to_charge');
  end if;
  -- Stripe's minimum charge: MX$10 in pesos, 50 of the hundredths elsewhere.
  v_min := case lower(b.currency) when 'mxn' then 1000 else 50 end;
  if v_charge < v_min then
    return jsonb_build_object('ok', false, 'code', 'card_minimum', 'min_cents', v_min, 'charge_cents', v_charge);
  end if;
  select coalesce(left(coalesce(nullif(trim(c.first_name), ''), 'Guest'), 40), 'Guest') into v_label
    from public.consumers c where c.id = b.consumer_id;

  -- ONE row holds the credit and names the card part; the tip rides on the
  -- charge (tip_cents), as on a cash bill. Its request id is the bill's
  -- version, so a retry after a failed card (version + 1) opens a new row.
  -- It expires no sooner than 15 minutes from now: the cron releases a row
  -- whose PaymentIntent never got named only after that.
  -- MESITA-6725: Mesita's 5% of the card part of the bill (money.ts
  -- MESITA_FEE_BPS_BILL), never of the tip or the credit part. Owed, not
  -- taken at the charge: the row stays 'invoice' and the monthly charge
  -- bills it.
  insert into public.wallet_payments (
    consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
    currency, status, request_id, livemode, expires_at, part, bill_id, stripe_account_id,
    application_fee_cents)
  values (
    b.consumer_id, b.place_id, b.bill_cents, v_credit, v_outside_bill, 0, b.tip_cents,
    b.currency, 'open', public.pay_bill_card_request(b.id, b.version), b.livemode,
    greatest(b.deadline_at, p_now + interval '15 minutes'), 'card', b.id, p_stripe_account,
    floor(v_outside_bill::numeric * 500 / 10000)::integer)
  returning id into v_payment;

  update public.pay_bills
     set status = 'accepted', tender = 'card', credit_cents = v_credit, cash_cents = 0, card_cents = v_charge,
         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
         cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer,
         charging_at = p_now, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'sent', 'to', 'accepted', 'tender', 'card');

  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id, 'status', 'charging',
    'payment_id', v_payment, 'version', b.version, 'charge_cents', v_charge, 'credit_cents', v_credit,
    'currency', b.currency, 'stripe_account', p_stripe_account, 'payment_intent_id', null, 'payment_status', 'open');
end $$;
revoke all on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz) to service_role;
comment on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz) is
  'MESITA-6653, MESITA-6725: the guest''s Pay by card on a sent bill, only while the place''s pay_cards is On and p_stripe_account charges for it. Holds the credit on ONE wallet_payments row (part card) whose application_fee_cents is Mesita''s 5% of the card part of the bill (never the tip), owed and billed monthly (no application fee at the charge), and sets charging_at, so nothing ends the ticket until Stripe answers. Refuses a card part under Stripe''s minimum (card_minimum), a bill the waiter already received (received) and one credit covers (nothing_to_charge). The same version again replays the same row. Service role only.';
