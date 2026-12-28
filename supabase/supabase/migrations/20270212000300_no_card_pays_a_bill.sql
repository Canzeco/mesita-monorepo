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
--
-- pay_bill_card_request stays: pay_bill_accept names a second hold with it.
-- The columns card_cents and tender 'card' stay, for the reads that list them.
--
-- Rollback: a follow-up migration that restores the bodies of
-- 20270211233100_pay_bill_accept_no_token_hash.sql and of the settle doors.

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
