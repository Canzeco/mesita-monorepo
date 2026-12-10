-- MESITA-6600: every pay_bill_* step that prices a bill under the locks reads
-- the wallet at clock_timestamp(), never at the transaction's start.
--
-- The race (audit 2026-12-10): pay_bill_accept takes pay_bill_lock, then
-- wallet_lock. wallet_send_credit takes only wallet_lock, so a gift sent at
-- the same moment can win that lock and commit its gift_out first, with
-- available_at = now() of its own, later, transaction. The accept then
-- re-quoted at its own start time; wallet_balance counted the gift_out as
-- pending, spendable still read the full balance, the quote matched, and the
-- same credit was held for the bill and handed to the friend.
-- wallet_send_credit already reads at clock_timestamp(); this closes the
-- accept side: right after the locks, the quote reads the wallet at
-- greatest(p_now, clock_timestamp()) in pay_bill_accept, pay_bill_receive
-- and pay_bill_requote (both locks) and pay_bill_send (pay_bill_lock; it
-- prices, the accept re-checks). Only the quote's read moves: every time the
-- call writes or compares (deadline, held_at, the spend's available_at)
-- stays p_now, so nothing else changes. A p_now in the future is kept.
--
-- Bodies copied from the live definitions (pg_proc md5 matched on
-- 2026-12-10): pay_bill_accept from
-- 20270126101100_private_photo_ended_notice_expired_cash.sql,
-- pay_bill_receive and pay_bill_requote from 20261204130000_bills_one_row.sql,
-- pay_bill_send from 20270126104000_waiter_codes_gone_step_one.sql. The
-- search_path is the live one (pg_catalog, public, pg_temp). Signatures are
-- unchanged, so grants carry over.

create or replace function public.pay_bill_accept(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text,
  p_window_minutes integer default 60, p_now timestamptz default now())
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

  v_ready := b.received_version is not distinct from b.version;
  v_credit := (q->>'credit_cents')::integer;
  v_cash := (q->>'outside_bill_cents')::integer + b.tip_cents;
  v_tender := case when v_cash > 0 then 'cash' else 'credits' end;
  select coalesce(left(coalesce(nullif(trim(c.first_name), ''), 'Guest'), 40), 'Guest') into v_label
    from public.consumers c where c.id = b.consumer_id;

  -- The payment row holds the credit (wallet_balance) until the bill is paid
  -- or ended. It expires no sooner than the ticket's clock.
  if v_tender = 'cash' then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, b.bill_cents, v_credit, 0, b.bill_cents - v_credit, b.tip_cents,
      b.currency, 'open', b.id, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'outside', b.id);
  elsif v_credit > 0 then
    insert into public.wallet_payments (
      consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
      currency, status, request_id, livemode, expires_at, part, bill_id)
    values (
      b.consumer_id, b.place_id, v_credit, v_credit, 0, 0, 0,
      b.currency, 'open', b.id, b.livemode, greatest(b.deadline_at, p_now + interval '5 minutes'), 'credit', b.id);
  end if;

  update public.pay_bills
     set status = 'accepted', tender = v_tender, credit_cents = v_credit,
         cash_cents = case when v_tender = 'cash' then v_cash else 0 end, card_cents = 0,
         held_at = p_now, token_hash = p_token_hash, guest_label = coalesce(v_label, 'Guest'),
         cashback_line = q->>'line', cashback_bps = (q->>'cashback_bps')::integer,
         charging_at = case when v_ready then p_now end,
         confirmed_key_hash = case when v_ready then b.received_key_hash end,
         updated_at = p_now, received_version = null, received_at = null, received_key_hash = null
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'sent', 'to', 'accepted', 'tender', v_tender);

  -- The waiter already took it: the guest's Pay is the second half.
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

create or replace function public.pay_bill_receive(
  p_bill_id uuid, p_place_id uuid, p_version integer, p_key_hash text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_read_at timestamptz;
  b public.pay_bills;
  q jsonb;
  r jsonb;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;
  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  -- MESITA-6600: read the wallet at the clock (see pay_bill_accept).
  v_read_at := greatest(p_now, clock_timestamp());
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.status = 'paid' then return jsonb_build_object('ok', true, 'outcome', 'paid', 'tab_id', b.id); end if;
  if b.status = 'accepted' then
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
  if b.version is distinct from p_version then
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version);
  end if;
  if b.received_version is not distinct from b.version then
    return jsonb_build_object('ok', true, 'outcome', 'ready');
  end if;
  q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, v_read_at);
  if q is distinct from b.quote then
    update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null
     where id = b.id;
    return jsonb_build_object('ok', false, 'code', 'stale', 'version', b.version + 1);
  end if;
  update public.pay_bills
     set received_version = b.version, received_at = p_now, received_key_hash = p_key_hash,
         took_cents = (q->>'outside_cents')::integer, updated_at = p_now
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ready');
end $$;

create or replace function public.pay_bill_requote(p_consumer_id uuid, p_place_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_read_at timestamptz;
  b public.pay_bills;
  q jsonb;
  n integer := 0;
begin
  if not exists (
    select 1 from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent') then
    return 0;
  end if;
  perform public.pay_bill_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, p_place_id);
  -- MESITA-6600: read the wallet at the clock (see pay_bill_accept).
  v_read_at := greatest(p_now, clock_timestamp());
  for b in
    select * from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent'
       and ended_by is null and left_by is null and not not_mine and deadline_at > p_now
     for update
  loop
    q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, v_read_at);
    if q is distinct from b.quote then
      update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
             received_version = null, received_at = null, received_key_hash = null
       where id = b.id;
      n := n + 1;
    end if;
  end loop;
  return n;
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
         quote = q, staff_key_hash = p_key_hash, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null,
         expires_at = b.deadline_at
   where id = b.id returning * into b;
  return jsonb_build_object('ok', true, 'outcome', 'sent', 'version', b.version, 'expires_at', b.deadline_at, 'deadline_at', b.deadline_at);
end $$;

-- The two other under-lock reads that gate a hold: wallet_open_outside and
-- wallet_open_outside_capped (no EF or app calls them on main today, so the
-- race is not reachable, but the Done line covers every hold gate). Each
-- wallet_balance read passes clock_timestamp() instead of the default now().
-- Bodies copied from the live definitions on 2026-12-10 (last in the repo:
-- 20261116230000_drop_cashback_schema.sql); nothing else changes.

create or replace function public.wallet_open_outside(
  p_consumer_id uuid, p_place_id uuid, p_credit_cents integer, p_outside_cents integer, p_tip_cents integer,
  p_currency text, p_livemode boolean, p_request_id uuid, p_proof_token text, p_ticket text,
  p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_prior public.wallet_payments;
  v_spendable integer;
  v_id uuid;
begin
  if p_outside_cents is null or p_outside_cents <= 0
     or p_credit_cents is null or p_credit_cents < 0 or p_tip_cents is null or p_tip_cents < 0 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  if p_consumer_id is null or p_request_id is null or p_expires_at is null then
    raise exception 'wallet_open_outside: consumer, request_id and expiry are required';
  end if;
  p_currency := lower(p_currency);

  perform public.wallet_lock(p_consumer_id, p_place_id);

  select * into v_prior from public.wallet_payments
   where consumer_id = p_consumer_id and request_id = p_request_id;
  if found then
    if v_prior.place_id <> p_place_id or v_prior.outside_cents = 0 or v_prior.livemode <> p_livemode then
      return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_prior.id);
    end if;
    if v_prior.paid_at is not null then
      return jsonb_build_object('ok', true, 'outcome', 'already_paid', 'payment_id', v_prior.id,
        'status', v_prior.status, 'credit_cents', v_prior.credit_cents, 'outside_cents', v_prior.outside_cents,
        'tip_cents', v_prior.tip_cents, 'currency', v_prior.currency, 'paid_at', v_prior.paid_at,
        'proof_token', v_prior.proof_token);
    end if;
    if v_prior.status in ('opening', 'open') then
      return jsonb_build_object('ok', true, 'outcome', 'in_progress', 'payment_id', v_prior.id,
        'expires_at', v_prior.expires_at);
    end if;
    if v_prior.status = 'expired' then
      return jsonb_build_object('ok', false, 'code', 'closed', 'payment_id', v_prior.id);
    end if;
    if v_prior.status = 'failed' then
      select b.spendable_cents into v_spendable
        from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
      if p_credit_cents > coalesce(v_spendable, 0) then
        return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', coalesce(v_spendable, 0));
      end if;
      update public.wallet_payments
         set status = 'open', credit_cents = p_credit_cents, outside_cents = p_outside_cents,
             amount_cents = p_credit_cents + p_outside_cents,
             tip_cents = p_tip_cents, expires_at = p_expires_at,
             ticket = p_ticket, proof_token = coalesce(proof_token, p_proof_token), updated_at = now()
       where id = v_prior.id;
      return jsonb_build_object('ok', true, 'outcome', 'opened', 'payment_id', v_prior.id, 'expires_at', p_expires_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_prior.id);
  end if;

  select b.spendable_cents into v_spendable
    from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
  v_spendable := coalesce(v_spendable, 0);
  if p_credit_cents > v_spendable then
    return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', v_spendable);
  end if;

  begin
    insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents,
                                        tip_cents, currency, status, request_id, ticket,
                                        proof_token, livemode, expires_at)
    values (p_consumer_id, p_place_id, p_credit_cents + p_outside_cents, p_credit_cents, 0, p_outside_cents,
            p_tip_cents, p_currency, 'open', p_request_id, p_ticket,
            p_proof_token, p_livemode, p_expires_at)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.wallet_payments
     where consumer_id = p_consumer_id and request_id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_id);
  end;

  return jsonb_build_object('ok', true, 'outcome', 'opened', 'payment_id', v_id, 'expires_at', p_expires_at);
end;
$$;

create or replace function public.wallet_open_outside_capped(
  p_consumer_id uuid, p_place_id uuid, p_bill_cents integer, p_tip_cents integer, p_currency text,
  p_livemode boolean, p_request_id uuid, p_proof_token text, p_ticket text, p_expires_at timestamptz,
  p_max_per_day integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_spendable integer;
  v_credit integer;
  v_count integer;
  v_prior public.wallet_payments;
  v_res jsonb;
begin
  if p_bill_cents is null or p_bill_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  p_currency := lower(p_currency);
  perform public.wallet_lock(p_consumer_id, p_place_id);

  select * into v_prior from public.wallet_payments where consumer_id = p_consumer_id and request_id = p_request_id;
  if found then
    v_res := public.wallet_open_outside(p_consumer_id, p_place_id, v_prior.credit_cents, greatest(v_prior.outside_cents, 1),
      v_prior.tip_cents, p_currency, p_livemode, p_request_id, p_proof_token, p_ticket, p_expires_at);
    return v_res || jsonb_build_object('credit_cents', v_prior.credit_cents, 'outside_cents', v_prior.outside_cents,
      'tip_cents', v_prior.tip_cents);
  end if;

  select b.spendable_cents into v_spendable
    from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
  v_credit := least(greatest(coalesce(v_spendable, 0), 0), p_bill_cents);
  if p_bill_cents - v_credit <= 0 then
    return jsonb_build_object('ok', false, 'code', 'credit_covers',
      'spendable_cents', coalesce(v_spendable, 0), 'bill_cents', p_bill_cents);
  end if;

  select count(*) into v_count from public.wallet_payments
   where consumer_id = p_consumer_id and place_id = p_place_id and livemode = p_livemode
     and outside_cents > 0 and created_at > now() - interval '1 day'
     and status not in ('expired', 'failed');
  if v_count >= p_max_per_day then
    return jsonb_build_object('ok', false, 'code', 'outside_limit', 'max_per_day', p_max_per_day);
  end if;

  v_res := public.wallet_open_outside(p_consumer_id, p_place_id, v_credit, p_bill_cents - v_credit, p_tip_cents,
    p_currency, p_livemode, p_request_id, p_proof_token, p_ticket, p_expires_at);
  if (v_res ->> 'ok')::boolean then
    v_res := v_res || jsonb_build_object('credit_cents', v_credit, 'outside_cents', p_bill_cents - v_credit, 'tip_cents', p_tip_cents);
  end if;
  return v_res;
end;
$$;
