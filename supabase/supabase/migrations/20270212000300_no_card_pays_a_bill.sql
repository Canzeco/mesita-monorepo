-- MESITA-8096 (Pato, 2026-12-27: "vamos a quitar los pagos de terminal
-- completamente", "entonces es puro prepago"): no card pays a bill through
-- Mesita. A bill is covered by credits and the rest is paid outside, at the
-- place's own terminal or in cash. A card only buys vouchers.
--
-- Production when this was written: 0 bills, 0 card rows on a bill, 0 places
-- with pay_cards on. So nothing is in flight and the whole path goes:
--
--   1. pay_bill_accept_card, the only door that opened a card charge for a
--      bill, refuses every call (card_off). It and pay_bill_card_failed are
--      dropped once no deployed function names them (contract-drops);
--      pay_bill_card_paid, called only from the SQL below, goes now.
--   2. pay_bill_pay, wallet_settle_payment and wallet_release_payment, the
--      same as before without their card-bill branch.
--   3. pay_cards reads false everywhere and decides nothing.
--   4. pay_bill_accept takes p_max_credit_cents, the credits on the guest's
--      screen: a guest who paid their waiter MX$300 is recorded as paying
--      MX$300, whatever credits landed meanwhile. Dropped and created again,
--      so there is one signature; the old named call still finds it.
--
-- pay_bill_card_request stays: pay_bill_accept names a second hold with it.
-- The columns card_cents and tender 'card' stay, for the reads that list them.
--
-- Rollback: a follow-up migration that restores the bodies of
-- 20270211233100_pay_bill_accept_no_token_hash.sql, of pay_bill_card_paid and
-- of the settle doors.

do $$
begin
  if exists (select 1 from public.pay_bills where tender = 'card' and status = 'accepted')
     or exists (select 1 from public.wallet_payments
                 where bill_id is not null and part = 'card' and status in ('opening', 'open')) then
    raise exception 'MESITA-8096: a card is paying a bill now; settle it first';
  end if;
end $$;

create or replace function public.pay_bill_accept_card(
  p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_stripe_account text,
  p_now timestamptz default now(), p_use_credits boolean default true)
returns jsonb
language sql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object('ok', false, 'code', 'card_off');
$function$;
comment on function public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean) is
  'MESITA-8096: refuses every call (card_off). No card pays a bill. Dropped once no deployed function names it.';

create or replace function public.pay_bill_pay(p_bill_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  b public.pay_bills;
  w public.wallet_payments;
  v_earn integer;
  v_line text;
  v_bps integer;
  r record;
  v_amount integer;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.wallet_lock(b.consumer_id, b.place_id);
  -- MESITA-5875: the place's buy lock, the one wallet_open_purchase's
  -- first-timer check reads under: a Welcome open waits for this bill, or
  -- this bill for it.
  perform internal.place_capacity_lock(b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
  end if;
  if b.status <> 'accepted' or b.tender is null then
    return jsonb_build_object('ok', false, 'code', 'released', 'end_reason', b.end_reason);
  end if;

  select * into w from public.wallet_payments
   where bill_id = b.id order by created_at desc limit 1 for update;
  if found and w.paid_at is null then
    if w.status not in ('opening', 'open') then
      return jsonb_build_object('ok', false, 'code', 'released');
    end if;
    update public.wallet_payments set status = 'paid', paid_at = p_now, updated_at = now() where id = w.id;
    if w.credit_cents > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
      values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
    end if;
  end if;

  update public.pay_bills
     set status = 'paid', paid_at = p_now, charging_at = coalesce(charging_at, p_now), updated_at = p_now
   where id = b.id;

  -- The cashback (was the pay_tabs_grant_cashback trigger): on what was not
  -- credit, tip out.
  begin
    v_earn := case b.tender when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents else 0 end;
    if v_earn > 0 and b.consumer_id is not null
       and (b.cashback_bps is not null
            or exists (select 1 from public.place_settings s where s.place_id = b.place_id and s.loyalty_cards))
       and not exists (select 1 from public.wallet_entries e where e.bill_id = b.id and e.kind = 'cashback') then
      v_line := case when b.cashback_bps is not null then coalesce(b.cashback_line, 'returning') else 'returning' end;
      select * into r from public.place_cashback_rates(b.place_id);
      v_bps := coalesce(b.cashback_bps, case v_line when 'returning' then r.returning_bps else 0 end);
      v_amount := least((v_earn::bigint * coalesce(v_bps, 0) / 10000)::integer, public.visit_cashback_cap_cents());
      if v_amount > 0 then
        insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, bill_id, livemode, available_at, reason)
        values (b.consumer_id, b.place_id, 'cashback', v_amount, lower(b.currency), b.id, b.livemode,
                p_now + interval '1 hour', v_line);
      end if;
    end if;
  exception when others then
    raise warning 'pay_bill_pay cashback (%): %', b.id, sqlerrm;
  end;

  -- MESITA-5809: the guest is told, once per bill, whichever path paid it. A
  -- courtesy row never undoes the payment: a failure is a warning, and the
  -- bill stays paid.
  begin
    perform public.pay_bill_notify_paid(b.id);
  exception when others then
    raise warning 'pay_bill_pay: bill_paid not written for %: %', b.id, sqlerrm;
  end;

  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'paid', 'tender', b.tender);
  return jsonb_build_object('ok', true, 'outcome', 'closed', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
end $function$;

create or replace function public.wallet_settle_payment(p_payment_id uuid, p_payment_intent text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_payments;
  v_paid_at timestamptz := now();
begin
  select * into v from public.wallet_payments where id = p_payment_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.paid_at is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid', 'payment_id', v.id, 'status', v.status,
      'credit_cents', v.credit_cents, 'card_cents', v.card_cents, 'tip_cents', v.tip_cents,
      'currency', v.currency, 'paid_at', v.paid_at, 'proof_token', v.proof_token);
  end if;
  if v.status in ('failed', 'expired', 'needs_review') then
    update public.wallet_payments
       set stripe_error = 'late_completion',
           stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
           status = 'needs_review', updated_at = now()
     where id = v.id;
    return jsonb_build_object('ok', true, 'outcome', 'late_completion', 'payment_id', v.id, 'was', v.status);
  end if;

  perform public.wallet_lock(v.consumer_id, v.place_id);
  update public.wallet_payments
     set status = 'paid', paid_at = v_paid_at, updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         stripe_error = null
   where id = v.id;

  if v.credit_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'spend', -v.credit_cents, v.currency, v.id, v.livemode, v_paid_at);
  end if;
  return jsonb_build_object('ok', true, 'outcome', 'paid', 'payment_id', v.id, 'status', 'paid',
    'credit_cents', v.credit_cents, 'card_cents', v.card_cents, 'tip_cents', v.tip_cents,
    'currency', v.currency, 'paid_at', v_paid_at, 'proof_token', v.proof_token);
end $function$;

create or replace function public.wallet_release_payment(p_payment_id uuid, p_status text, p_error text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_payments;
begin
  if p_status not in ('expired', 'failed') then
    return jsonb_build_object('ok', false, 'code', 'bad_status');
  end if;
  select * into v from public.wallet_payments where id = p_payment_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status not in ('opening', 'open') then
    return jsonb_build_object('ok', true, 'outcome', 'unchanged', 'status', v.status);
  end if;
  update public.wallet_payments
     set status = p_status, stripe_error = coalesce(p_error, stripe_error), updated_at = now()
   where id = v.id;
  return jsonb_build_object('ok', true, 'outcome', 'released', 'status', p_status);
end $function$;

drop function if exists public.pay_bill_card_paid(uuid, uuid, text, timestamptz);

update public.place_settings set pay_cards = false where pay_cards;

comment on column public.place_settings.pay_cards is
  'MESITA-8096: retired. It let a guest pay a bill by card through Mesita; no card pays a bill now, nothing writes it On and nothing reads it to charge.';

drop function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean);
CREATE OR REPLACE FUNCTION public.pay_bill_accept(p_bill_id uuid, p_consumer_id uuid, p_version integer, p_token_hash text, p_window_minutes integer DEFAULT 60, p_now timestamp with time zone DEFAULT now(), p_use_credits boolean DEFAULT true, p_max_credit_cents integer DEFAULT NULL::integer)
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
  -- MESITA-8096: the most credit this Pay may spend; null is all of it.
  v_max integer := case when coalesce(p_use_credits, true) then p_max_credit_cents else 0 end;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_max_credit_cents < 0 then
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
  -- MESITA-8096: the guest pays what their phone showed. Credits that landed
  -- since (a voucher, a gift, a bonus) stay in their wallet when that is all
  -- that changed; fewer credits than shown is another bill.
  if (q is distinct from b.quote
      and (v_max is null or (q->>'credit_cents')::integer < v_max
           or q - array['credit_cents', 'outside_bill_cents', 'outside_cents', 'cashback_cents', 'cashback_capped']
              is distinct from b.quote - array['credit_cents', 'outside_bill_cents', 'outside_cents', 'cashback_cents', 'cashback_capped']))
     or (q->>'credit_cents')::integer < v_max then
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

  -- MESITA-7096, MESITA-8096: "Use my credits" off, or the credits on screen:
  -- the rest of the bill is paid outside.
  if (q->>'credit_cents')::integer > v_max then
    q := q || jsonb_build_object(
      'credit_cents', v_max,
      'outside_bill_cents', (q->>'outside_bill_cents')::integer + (q->>'credit_cents')::integer - v_max,
      'outside_cents', (q->>'outside_cents')::integer + (q->>'credit_cents')::integer - v_max);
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
revoke all on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean, integer) from public, anon, authenticated;
grant execute on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean, integer) to service_role;
comment on function public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean, integer) is
  'The guest''s Pay on a sent bill. Credit that covers the bill and no tip pays it at once. Anything left for the table holds the credit and waits for the waiter''s "I received" (pay_bill_receive) or "Not yet" (pay_bill_not_received). p_max_credit_cents is the credit on the guest''s screen: never more is spent, and fewer than that answers quote_changed (MESITA-8096). p_use_credits false is a maximum of 0 (MESITA-7096). Service role only.';
comment on function public.pay_bill_card_failed(uuid, uuid, text, timestamptz) is
  'MESITA-8096: nothing calls it. No card pays a bill. Dropped once no deployed function names it.';
