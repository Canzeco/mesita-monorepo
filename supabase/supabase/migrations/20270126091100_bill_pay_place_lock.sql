-- MESITA-5875 — a bill paid and a Welcome opened at one place are ordered.
--
-- wallet_open_purchase (20270126090000_welcome_first_timer.sql) checks "no
-- paid bill here" under the place's `wallet_purchase_cap` advisory lock. A
-- bill paid with credits already took that lock: its spend entry fires
-- wallet_entries_link_lines (internal.wallet_entry_link_lines), in the same
-- transaction as the paid status. A cash bill with no credit and no cashback
-- writes no entry, so it took no place lock, and a Welcome open in the same
-- instant read the bill as unpaid. pay_bill_pay is the one function that sets
-- a bill paid (pay_bill_accept, pay_bill_receive and pay_bill_cash_receive
-- all call it); it now takes the place's lock before it writes, after the
-- guest's wallet_lock: the order the entry trigger already takes them in, so
-- no new wait cycle. Same body otherwise, as live.

create or replace function public.pay_bill_pay(p_bill_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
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
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || b.place_id::text, 0));
  select * into b from public.pay_bills where id = p_bill_id for update;
  if b.status = 'paid' then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
  end if;
  if b.status <> 'accepted' or b.tender is null then
    return jsonb_build_object('ok', false, 'code', 'released', 'end_reason', b.end_reason);
  end if;
  if b.tender = 'card' then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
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

  -- The cashback (was the pay_tabs_grant_cashback trigger).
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

  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'paid', 'tender', b.tender);
  return jsonb_build_object('ok', true, 'outcome', 'closed', 'attempt_id', b.id, 'tab_id', b.id, 'status', 'paid');
end $$;

-- create or replace keeps the grants (service_role only); said again here.
revoke all on function public.pay_bill_pay(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_pay(uuid, timestamptz) to service_role;
comment on function public.pay_bill_pay(uuid, timestamptz) is
  'MESITA-5452/5875: the one door that sets a bill paid (cash or credits; a card bill answers card_pending). Under the guest''s wallet_lock and then the place''s wallet_purchase_cap lock (the one wallet_open_purchase''s Welcome first-timer check reads under), it marks the bill''s payment row paid, writes the credit spend, sets the bill paid and grants a cash bill''s cashback. Called by pay_bill_accept, pay_bill_receive and pay_bill_cash_receive. Service role only.';
