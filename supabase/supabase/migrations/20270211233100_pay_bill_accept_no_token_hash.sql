-- MESITA-7933, 1 of 2: a bill's accept stops writing pay_bills.token_hash.
--
-- pay_bill_accept and pay_bill_accept_card are the only two functions left that
-- write the column (pay_bill_reissue_token went in MESITA-7922), and nothing
-- reads it: the waiter's scan resolves pay_codes. The next file drops it and
-- its two companions. Two files, two transactions: a call that began on the old
-- body is over, or already holds its lock on pay_bills, before the column goes.
--
-- Each body below is the live pg_get_functiondef of production, 2026-12-26 UTC,
-- minus one assignment. The whole difference, one line a function:
--
--   -         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
--   +         held_at = p_now, guest_label = coalesce(v_label, 'Guest'),
--   -         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
--   +         held_at = p_now, guest_label = coalesce(v_label, 'Guest'),
--
-- The signature stays, and so does the check that p_token_hash is 64 hex: the
-- Edge Functions keep sending it, every answer is the same, and no caller or
-- pgTAP call changes. `create or replace` keeps each owner (postgres), ACL
-- (postgres, service_role) and comment.
--
-- Rollback: a follow-up migration re-creates each function with the `-` line
-- above in place of its `+` line, once the column is back.

CREATE OR REPLACE FUNCTION public.pay_bill_accept(p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_window_minutes integer DEFAULT 60, p_now timestamp with time zone DEFAULT now(), p_use_credits boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
         held_at = p_now, guest_label = coalesce(v_label, 'Guest'),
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
end $function$;

CREATE OR REPLACE FUNCTION public.pay_bill_accept_card(p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_stripe_account text, p_now timestamp with time zone DEFAULT now(), p_use_credits boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
         held_at = p_now, guest_label = coalesce(v_label, 'Guest'),
         cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer,
         charging_at = p_now, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'sent', 'to', 'accepted', 'tender', 'card');

  return jsonb_build_object('ok', true, 'outcome', 'accepted', 'attempt_id', b.id, 'status', 'charging',
    'payment_id', v_payment, 'version', b.version, 'charge_cents', v_charge, 'credit_cents', v_credit,
    'currency', b.currency, 'stripe_account', p_stripe_account, 'payment_intent_id', null, 'payment_status', 'open');
end $function$;
