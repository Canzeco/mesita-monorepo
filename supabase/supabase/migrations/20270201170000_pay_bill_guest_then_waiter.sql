-- MESITA-7096 (Pato, 2026-12-15): the guest picks how to pay, and cash goes
-- in order: the guest's "I paid", then the waiter's "I received".
--
--   pay_bill_accept       p_use_credits (the guest's switch); credit that
--                         covers it all is paid by this one tap, no Receive
--   pay_bill_accept_card  p_use_credits
--   pay_bill_receive      only after the guest's "I paid" (not_accepted before)
--   pay_bill_not_received NEW: the waiter's "Not yet". The hold is freed and
--                         the bill goes back to the guest at version + 1,
--                         marked not_received_at
--   pay_bill_card_failed  prices the bill again when it goes back
--   pay_bill_send         a new amount clears not_received_at
--   pay_bill_seen         the waiter's silence ends a bill only before Send;
--                         after it the ten-minute clock does
--   pay_bill_away         an allowance up to ten minutes: the guest paying at
--                         the table is excused for the whole ticket
--
-- Bodies copied from the live definitions: pay_bill_accept and pay_bill_send
-- from 20270130123700, pay_bill_accept_card from 20270131220100,
-- pay_bill_receive from 20270130160000, pay_bill_card_failed from
-- 20270130160100, pay_bill_seen and pay_bill_away from 20270126094400. The two accepts gain one defaulted argument: a new
-- signature, so the old one is dropped here and every call that leaves it
-- out still resolves. pay_bill_unreceive and the received_* columns have no
-- caller after this change; a later migration drops them.

alter table public.pay_bills add column if not exists not_received_at timestamptz;
comment on column public.pay_bills.not_received_at is
  'MESITA-7096: the waiter tapped "Not yet" on the guest''s "I paid" at this time, and the bill went back to the guest. Null once the guest pays again or the waiter sends a new amount.';

-- ━━━ The guest's Pay ━━━

drop function if exists public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz);
create or replace function public.pay_bill_accept(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text,
  p_window_minutes integer default 60, p_now timestamptz default now(), p_use_credits boolean default true)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_read_at timestamptz;
  b public.pay_bills;
  q jsonb;
  r jsonb;
  v_ready boolean;
  v_credit integer;
  v_cash integer;
  v_tender text;
  v_label text;
  v_other uuid;
  v_request uuid;
  v_ended uuid[] := '{}';
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id and consumer_id = p_consumer_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  perform public.pay_bill_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, b.place_id);
  -- MESITA-6600: read the wallet at the clock, not at the transaction's
  -- start. A wallet_send_credit that won wallet_lock first committed its
  -- gift_out with available_at = its own later now(); read at this call's
  -- start that debit counts as pending, not available, and the same credit
  -- would be held for the bill too. Follow-up candidate (not here):
  -- wallet_balance could subtract pending debits from spendable outright.
  v_read_at := greatest(p_now, clock_timestamp());
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id);
  end if;
  if b.status = 'accepted' then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'attempt_id', b.id,
      'status', case when b.tender = 'cash' then 'due' else 'opening' end, 'tab_id', null);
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

  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, v_read_at);
  if q is distinct from b.quote then
    update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'quote_changed', 'version', b.version + 1);
  end if;

  -- One live ticket per guest: one past its clock and not being paid ends
  -- here (the timer); any other refuses.
  for v_other in
    select id from public.pay_bills
     where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id
  loop
    if exists (select 1 from public.pay_bills x where x.id = v_other and x.deadline_at <= p_now and x.charging_at is null) then
      r := public.pay_bill_end(v_other, 'timer', null, null, p_now);
      if r->>'outcome' = 'ended' then v_ended := v_ended || v_other; end if;
    end if;
  end loop;
  if exists (select 1 from public.pay_bills
              where consumer_id = b.consumer_id and livemode = b.livemode and status = 'accepted' and id <> b.id) then
    return jsonb_build_object('ok', false, 'code', 'too_many_open', 'ended_ids', to_jsonb(v_ended));
  end if;

  -- MESITA-7096: "Use my credits" off. The bill on screen was checked above;
  -- what is paid leaves the credit alone.
  if not coalesce(p_use_credits, true) then
    q := q || jsonb_build_object('credit_cents', 0, 'outside_bill_cents', b.bill_cents,
                                 'outside_cents', b.bill_cents + b.tip_cents);
  end if;
  v_credit := (q->>'credit_cents')::integer;
  v_cash := (q->>'outside_bill_cents')::integer + b.tip_cents;
  v_tender := case when v_cash > 0 then 'cash' else 'credits' end;
  -- MESITA-7096: credit that covers it all is paid by this tap: nothing is
  -- left for the waiter to receive. Anything paid at the table waits for the
  -- waiter's "I received", which comes after this tap and never before it.
  v_ready := v_tender = 'credits';
  select coalesce(left(coalesce(nullif(trim(c.first_name), ''), 'Guest'), 40), 'Guest') into v_label
    from public.consumers c where c.id = b.consumer_id;

  -- The bill's first hold is named by the bill; one after a "Not yet" by the
  -- bill and its version, so a failed row never blocks the next try.
  v_request := case when exists (select 1 from public.wallet_payments x where x.consumer_id = b.consumer_id and x.request_id = b.id)
                    then public.pay_bill_card_request(b.id, b.version) else b.id end;

  -- The payment row holds the credit (wallet_balance) until the bill is paid
  -- or ended. It expires no sooner than the ticket's clock.
  if v_tender = 'cash' then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, b.bill_cents, v_credit, 0, b.bill_cents - v_credit, b.tip_cents,
      b.currency, 'open', v_request, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'outside', b.id);
  elsif v_credit > 0 then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, v_credit, v_credit, 0, 0, 0,
      b.currency, 'open', v_request, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'credit', b.id);
  end if;

  update public.pay_bills
     set status = 'accepted', quote = q, not_received_at = null, tender = v_tender, credit_cents = v_credit,
         cash_cents = case when v_tender = 'cash' then v_cash else 0 end, card_cents = 0,
         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
         cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer,
         charging_at = case when v_ready then p_now end,
         updated_at = p_now, received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'sent', 'to', 'accepted', 'tender', v_tender);

  if v_ready then
    r := public.pay_bill_pay(b.id, p_now);
    if (r->>'ok')::boolean is not true then raise exception 'accept_pay:%', r->>'code'; end if;
    return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id, 'status', 'closed', 'tab_id', b.id,
      'ended_ids', to_jsonb(v_ended));
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id,
    'status', case when v_tender = 'cash' then 'due' else 'opening' end, 'tab_id', null,
    'ended_ids', to_jsonb(v_ended));
end $$;
revoke all on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean) to service_role;
comment on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean) is
  'The guest''s Pay on a sent bill, card aside. Credit that covers the bill and no tip pays it at once. Anything left for the table holds the credit and waits for the waiter''s "I received" (pay_bill_receive) or "Not yet" (pay_bill_not_received). p_use_credits false pays it all at the table (MESITA-7096). Service role only.';

drop function if exists public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz);
create or replace function public.pay_bill_accept_card(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_stripe_account text,
  p_now timestamptz default now(), p_use_credits boolean default true)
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

  -- MESITA-7096: "Use my credits" off. The bill on screen was checked above;
  -- what is paid leaves the credit alone.
  if not coalesce(p_use_credits, true) then
    q := q || jsonb_build_object('credit_cents', 0, 'outside_bill_cents', b.bill_cents,
                                 'outside_cents', b.bill_cents + b.tip_cents);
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
     set status = 'accepted', quote = q, not_received_at = null, tender = 'card', credit_cents = v_credit, cash_cents = 0, card_cents = v_charge,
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
revoke all on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean) to service_role;
comment on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean) is
  'MESITA-6653, MESITA-6725, MESITA-7096: the guest''s Pay by card on a sent bill, only while the place''s pay_cards is On and p_stripe_account charges for it. Holds the credit (none with p_use_credits false) on ONE wallet_payments row (part card) whose application_fee_cents is Mesita''s 5% of the card part of the bill, never the tip, and sets charging_at, so nothing ends the ticket until Stripe answers. Refuses a card part under Stripe''s minimum (card_minimum) and a bill credit covers (nothing_to_charge). The same version again replays the same row. Service role only.';

-- ━━━ The waiter's answer to "I paid" ━━━

create or replace function public.pay_bill_receive(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_key_hash text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  b public.pay_bills;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', b.id); end if;
  if b.status = 'accepted' then
    -- MESITA-6653: Stripe pays a card bill, never the waiter's tap.
    if b.tender = 'card' then return jsonb_build_object('ok', false, 'code', 'confirming'); end if;
    -- A payment already going through finishes (MESITA-5236 E6).
    if b.charging_at is null and (b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now) then
      return jsonb_build_object('ok', false, 'code', 'ended');
    end if;
    if b.version is distinct from p_version then
      return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
    end if;
    if b.ending_at is not null then
      return jsonb_build_object('ok', false, 'code', 'already_final', 'end_reason', b.end_reason);
    end if;
    update public.pay_bills
       set charging_at = coalesce(charging_at, p_now), confirmed_key_hash = coalesce(confirmed_key_hash, p_key_hash)
     where id = b.id;
    r := public.pay_bill_pay(b.id, p_now);
    if (r->>'ok')::boolean is not true then raise exception 'receive_pay:%', r->>'code'; end if;
    return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', b.id);
  end if;

  if b.ended_by is not null or b.left_by is not null or b.status in ('cancelled', 'expired')
     or (b.status = 'sent' and b.deadline_at <= p_now) then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.status <> 'sent' then return jsonb_build_object('ok', false, 'code', b.status); end if;
  -- MESITA-7096: the guest says "I paid" first, then the waiter "I received".
  return jsonb_build_object('ok', false, 'code', 'not_accepted');
end $$;

create or replace function public.pay_bill_not_received(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  b public.pay_bills;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', b.id); end if;
  -- The same tap again: the bill is already back with the guest.
  if b.status = 'sent' and b.not_received_at is not null and b.version = p_version + 1 then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'version', b.version);
  end if;
  if b.ended_by is not null or b.left_by is not null or b.ending_at is not null
     or b.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.status <> 'accepted' then return jsonb_build_object('ok', false, 'code', 'not_accepted'); end if;
  -- A card is Stripe's to answer, and a payment going through finishes.
  if b.tender is distinct from 'cash' or b.charging_at is not null then
    return jsonb_build_object('ok', false, 'code', 'confirming');
  end if;
  if b.deadline_at <= p_now then return jsonb_build_object('ok', false, 'code', 'ended'); end if;
  if b.version is distinct from p_version then
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
  end if;
  -- The guest has another bill waiting for their answer: this one cannot go
  -- back to them next to it.
  if exists (select 1 from public.pay_bills o
              where o.consumer_id = b.consumer_id and o.livemode = b.livemode and o.status = 'sent' and o.id <> b.id) then
    return jsonb_build_object('ok', false, 'code', 'guest_busy');
  end if;

  update public.wallet_payments
     set status = 'failed', stripe_error = coalesce(stripe_error, 'not_received'), updated_at = now()
   where bill_id = b.id and paid_at is null and status in ('opening', 'open');
  update public.pay_bills
     set status = 'sent', version = b.version + 1, not_received_at = p_now,
         quote = public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents,
                                       greatest(p_now, clock_timestamp())),
         tender = null, credit_cents = null, cash_cents = null, card_cents = null, held_at = null,
         confirmed_key_hash = null, updated_at = p_now
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'sent', 'cash', 'not_received');
  return jsonb_build_object('ok', true, 'outcome', 'not_received', 'version', b.version + 1);
end $$;
revoke all on function public.pay_bill_not_received(uuid, uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_not_received(uuid, uuid, integer, timestamptz) to service_role;
comment on function public.pay_bill_not_received(uuid, uuid, integer, timestamptz) is
  'MESITA-7096: the waiter''s "Not yet" on a guest''s "I paid". Under pay_bill_lock and wallet_lock: the payment row fails (the held credit is free) and the bill goes back to sent at version + 1 with not_received_at set, so the guest pays and taps again, or picks another way. Never a card bill, a payment going through or a paid one. Replay-safe. Service role only.';

-- ━━━ Back to the guest, and a new amount ━━━

create or replace function public.pay_bill_card_failed(
  p_bill_id uuid, p_payment_id uuid, p_error text default null, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  b public.pay_bills;
  w public.wallet_payments;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  select * into w from public.wallet_payments where id = p_payment_id and bill_id = b.id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  -- Never fail what Stripe paid.
  if w.paid_at is not null then return jsonb_build_object('ok', false, 'code', 'paid', 'bill_id', b.id); end if;
  -- MESITA-6660: a row in review is Mesita's (the cron gave up on it, or
  -- its charge came late): a cancel that arrives after leaves the row and
  -- its bill as they are, as wallet_release_payment leaves any other row
  -- in review. Never a bill back at `sent` with a row still in review.
  if w.status = 'needs_review' then
    return jsonb_build_object('ok', false, 'code', 'needs_review', 'bill_id', b.id);
  end if;

  if w.status in ('opening', 'open') then
    update public.wallet_payments
       set status = 'failed', stripe_error = left(coalesce(p_error, stripe_error, 'card_failed'), 120), updated_at = now()
     where id = w.id;
  end if;

  -- Only the bill this row is charging moves; any other state is a replay.
  if b.status <> 'accepted' or b.tender is distinct from 'card' or b.ended_by is not null or b.left_by is not null
     or w.request_id is distinct from public.pay_bill_card_request(b.id, b.version) then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'bill_id', b.id, 'status', b.status, 'version', b.version);
  end if;

  update public.pay_bills set charging_at = null, updated_at = p_now where id = b.id;
  if b.deadline_at <= p_now
     or exists (select 1 from public.pay_bills o
                 where o.consumer_id = b.consumer_id and o.livemode = b.livemode and o.status = 'sent' and o.id <> b.id) then
    -- Past its clock: the ticket ends as the timer's (pay_bill_end frees
    -- every hold it still has and stores the reason).
    r := public.pay_bill_end(b.id, 'timer', null, null, greatest(p_now, b.deadline_at));
    if (r->>'ok')::boolean is not true then raise exception 'card_failed_end:%', r->>'code'; end if;
    raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'ended', 'card', 'failed');
    return jsonb_build_object('ok', true, 'outcome', 'ended', 'bill_id', b.id, 'status', 'expired');
  end if;

  -- Back to the guest's answer at a new version: another card (a new
  -- idempotency key) or Pay at the table. The waiter's Receive is new too.
  update public.pay_bills
     set status = 'sent', version = b.version + 1, tender = null,
         -- MESITA-7096: priced again, so a Pay with the credits switched off
         -- does not leave its own numbers on the bill.
         quote = public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents,
                                       greatest(p_now, clock_timestamp())), credit_cents = null, cash_cents = null,
         card_cents = null, held_at = null, charging_at = null, confirmed_key_hash = null,
         received_version = null, received_at = null, received_key_hash = null, needs_review_at = null,
         updated_at = p_now
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'sent', 'card', 'failed');
  return jsonb_build_object('ok', true, 'outcome', 'reopened', 'bill_id', b.id, 'status', 'sent', 'version', b.version + 1);
end $$;

create or replace function public.pay_bill_send(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_bill_cents integer, p_tip_cents integer, p_key_hash text,
  p_window_minutes integer default 15, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_read_at timestamptz;
  b public.pay_bills;
  q jsonb;
  v_other uuid;
begin
  -- p_window_minutes is ignored since MESITA-5236: the ticket's clock is deadline_at.
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  if coalesce(p_bill_cents, 0) <= 0 or p_bill_cents > 10000000 or coalesce(p_tip_cents, -1) < 0 or p_tip_cents > 10000000 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  perform public.pay_bill_lock(b.consumer_id);
  -- MESITA-6600: read the wallet at the clock (see pay_bill_accept).
  v_read_at := greatest(p_now, clock_timestamp());
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status in ('accepted', 'paid') then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
  if b.status = 'cancelled' or b.status = 'expired' or b.not_mine
     or b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;

  if b.version is distinct from p_version then
    -- The same numbers again: the answer to a first tap that got lost.
    if b.version = p_version + 1 and b.status = 'sent' and b.bill_cents = p_bill_cents and b.tip_cents = p_tip_cents then
      return jsonb_build_object('ok', true, 'outcome', 'replayed', 'version', b.version, 'deadline_at', b.deadline_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
  end if;
  if b.version >= 20 then return jsonb_build_object('ok', false, 'code', 'too_many'); end if;

  -- Another live ticket of this guest blocks (sent, or accepted and not paid);
  -- one past its clock does not (the poll or the cron ends it and tells the guest).
  select id into v_other from public.pay_bills
   where consumer_id = b.consumer_id and livemode = b.livemode and id <> b.id
     and ((status = 'sent' and deadline_at > p_now and ended_by is null and left_by is null)
       or (status = 'accepted' and (deadline_at > p_now or charging_at is not null)))
   limit 1;
  if v_other is not null then
    return jsonb_build_object('ok', false, 'code', 'guest_busy');
  end if;

  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, p_bill_cents, p_tip_cents, v_read_at);
  update public.pay_bills
     set status = 'sent', version = b.version + 1, bill_cents = p_bill_cents, tip_cents = p_tip_cents,
         quote = q, not_received_at = null, staff_key_hash = p_key_hash, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null,
         expires_at = b.deadline_at
   where id = b.id returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'sent', 'version', b.version, 'expires_at', b.deadline_at, 'deadline_at', b.deadline_at);
end $$;

-- ━━━ Who may put the phone away ━━━

create or replace function public.pay_bill_seen(
  p_bill_id uuid, p_side text, p_gone_seconds integer default 15, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  b public.pay_bills;
  other_at timestamptz;
begin
  if p_side not in ('guest', 'waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- One stamp per side every five seconds at most (MESITA-5823).
  if p_side = 'guest' then
    update public.pay_bills set guest_seen_at = p_now
     where id = p_bill_id and (guest_seen_at is null or guest_seen_at <= p_now - interval '5 seconds');
  else
    update public.pay_bills set waiter_seen_at = p_now
     where id = p_bill_id and (waiter_seen_at is null or waiter_seen_at <= p_now - interval '5 seconds');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.status not in ('open', 'sent', 'declined', 'accepted') or b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A payment going through (or being ended): nothing to end here.
  if b.status = 'accepted' and (b.charging_at is not null or b.ending_at is not null) then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  if b.deadline_at <= p_now then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', true, 'status', b.status);
  end if;
  -- Before the bill is sent (open, declined) only the waiter is watched.
  if p_side = 'waiter' and b.status in ('open', 'declined') then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side that gave its half may put the phone away: the waiter from Send on
  -- (MESITA-7096: a card or credit needs them no more, and "I received" comes
  -- whenever they look), the guest from their Pay on. The clock still ends it.
  if (p_side = 'waiter' and b.status = 'accepted') or (p_side = 'guest' and b.status in ('sent', 'accepted')) then
    return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
  end if;
  -- A side's silence counts from its last read, the bill's last change or the
  -- end of its lock allowance (MESITA-5940), whichever is latest.
  other_at := greatest(
    coalesce(case when p_side = 'guest' then b.waiter_seen_at else b.guest_seen_at end, b.updated_at),
    b.updated_at,
    coalesce(case when p_side = 'guest' then b.waiter_away_until else b.guest_away_until end, b.updated_at));
  if other_at <= p_now - make_interval(secs => p_gone_seconds) then
    return jsonb_build_object('ok', true, 'left', case when p_side = 'guest' then 'waiter' else 'guest' end,
      'deadline_passed', false, 'status', b.status);
  end if;
  return jsonb_build_object('ok', true, 'left', null, 'deadline_passed', false);
end $$;
revoke all on function public.pay_bill_seen(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_seen(uuid, text, integer, timestamptz) to service_role;

create or replace function public.pay_bill_away(
  p_bill_id uuid, p_side text, p_seconds integer, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_until timestamptz;
begin
  if p_side not in ('guest', 'waiter') or p_seconds is null or p_seconds < 0 or p_seconds > 600 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_side = 'guest' then
    update public.pay_bills
       set guest_away_until = greatest(coalesce(guest_away_until, p_now), p_now + make_interval(secs => p_seconds)),
           guest_seen_at = greatest(coalesce(guest_seen_at, p_now), p_now)
     where id = p_bill_id and status in ('open', 'sent', 'declined', 'accepted') and ended_by is null and left_by is null
    returning guest_away_until into v_until;
  else
    update public.pay_bills
       set waiter_away_until = greatest(coalesce(waiter_away_until, p_now), p_now + make_interval(secs => p_seconds)),
           waiter_seen_at = greatest(coalesce(waiter_seen_at, p_now), p_now)
     where id = p_bill_id and status in ('open', 'sent', 'declined', 'accepted') and ended_by is null and left_by is null
    returning waiter_away_until into v_until;
  end if;
  if v_until is null then
    return jsonb_build_object('ok', true, 'away_until', null);
  end if;
  return jsonb_build_object('ok', true, 'away_until', v_until);
end $$;
revoke all on function public.pay_bill_away(uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_away(uuid, text, integer, timestamptz) to service_role;
