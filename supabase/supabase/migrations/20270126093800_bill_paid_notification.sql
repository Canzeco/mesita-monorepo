-- MESITA-5809 — a guest is told when a bill payment completes: one
-- Me › Notifications row and one push, with the amount and its currency.
--
-- Until now a paid bill wrote no row: the guest saw it on the payment screen
-- and in Tickets, and nowhere else. The only bill row was ticket_ended, a
-- handshake one side left.
--
--   consumer_notifications.kind    + 'bill_paid'
--   consumer_notifications_bill_paid_key
--                                  one row per payload->>'key' = the bill id,
--                                  so two paths that pay one bill write one row.
--   pay_bill_notify_paid(bill)     the writer: one bill_paid row for a paid
--                                  bill's guest, the place, what they paid
--                                  (credits + cash + card, whole cents), how
--                                  much of it was credits, and the currency.
--                                  Answers the row's id, the one already
--                                  written when it was.
--   pay_bill_pay                   the one door that sets a bill paid
--                                  (pay_bill_accept, pay_bill_receive and
--                                  pay_bill_cash_receive all call it). Same
--                                  body as 20270126091100_bill_pay_place_lock,
--                                  and it calls the writer in the transaction
--                                  that pays, under the bill's row lock: the
--                                  second of two paths answers `already` and
--                                  writes nothing. The unique key is the
--                                  backstop.
--
-- A bill that ends unpaid (pay_bill_end: cancelled, expired) never passes
-- pay_bill_pay, so it writes no bill_paid row. The push is the Edge
-- Functions' (_shared/bills/bill-paid-push.ts), behind the
-- bill_payment_completed switch; the row is written whatever the switch says.
--
-- Additive and idempotent: a wider kind check, a partial unique index, one new
-- function and one replaced with the same signature. No data changes: bills
-- paid before this write no row.

-- ── 1. The kind ──────────────────────────────────────────────────────────────
alter table public.consumer_notifications
  drop constraint if exists consumer_notifications_kind_check;
alter table public.consumer_notifications
  add constraint consumer_notifications_kind_check
  check (kind in ('reservation', 'booking', 'credit_ready', 'ticket_ended', 'credit_arrived', 'bill_paid'));

create unique index if not exists consumer_notifications_bill_paid_key
  on public.consumer_notifications ((payload ->> 'key'))
  where kind = 'bill_paid';

comment on table public.consumer_notifications is
  'Me › Notifications. Kinds: reservation | booking (a reservation update; payload place_name / place_photo_url, MESITA-942, MESITA-2091), credit_ready (Pending credit turned Available, the bonus; payload key, place_id, place_name, place_photo_url, amount_cents, currency, ready_at; MESITA-3293), ticket_ended (a handshake one side left; payload key = bill id, place_id, place_name, place_photo_url, left = guest | waiter, amount_cents, currency; MESITA-5230), credit_arrived (a voucher purchase credited; payload key = purchase id (a basket''s lead), purchase_ids, place_id, place_name, place_photo_url, amount_cents, bonus_cents, currency, livemode, credited_at, bonus_at, bonus_wait_minutes; MESITA-5757) and bill_paid (a bill paid; payload key = bill id, bill_id, place_id, place_name, place_photo_url, amount_cents = credit + cash + card, credit_cents, bill_cents, tip_cents, currency, tender, livemode, paid_at; MESITA-5809). EF-only (RLS, no policies). Client roles: no privileges.';

-- ── 2. The writer of bill_paid ───────────────────────────────────────────────
create or replace function public.pay_bill_notify_paid(p_bill_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
  v_id uuid;
begin
  select * into b from public.pay_bills where id = p_bill_id;
  if not found or b.status <> 'paid' or b.consumer_id is null
     or not exists (select 1 from public.consumers c where c.id = b.consumer_id) then
    return null;
  end if;

  insert into public.consumer_notifications (consumer_id, kind, payload)
  select b.consumer_id, 'bill_paid',
         jsonb_strip_nulls(jsonb_build_object(
           'key', b.id::text,
           'bill_id', b.id,
           'place_id', b.place_id,
           'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
           'place_photo_url', nullif(pp.photos[1], ''),
           'amount_cents', coalesce(b.credit_cents, 0) + coalesce(b.cash_cents, 0) + coalesce(b.card_cents, 0),
           'credit_cents', coalesce(b.credit_cents, 0),
           'bill_cents', b.bill_cents,
           'tip_cents', b.tip_cents,
           'currency', upper(b.currency),
           'tender', b.tender,
           'livemode', b.livemode,
           'paid_at', b.paid_at))
    from (select 1) one
    left join public.places pp on pp.id = b.place_id
  on conflict ((payload ->> 'key')) where kind = 'bill_paid' do nothing
  returning id into v_id;
  if v_id is null then
    select n.id into v_id from public.consumer_notifications n
     where n.kind = 'bill_paid' and n.payload ->> 'key' = b.id::text;
  end if;
  return v_id;
end;
$function$;

revoke all on function public.pay_bill_notify_paid(uuid) from public, anon, authenticated;
grant execute on function public.pay_bill_notify_paid(uuid) to service_role;

comment on function public.pay_bill_notify_paid(uuid) is
  'MESITA-5809: the one Me › Notifications bill_paid row of a paid bill (keyed by consumer_notifications_bill_paid_key): the place, amount_cents = credit + cash + card, credit_cents, currency. Called by pay_bill_pay inside the payment. Answers the row''s id (the existing one when it was written before), null for a bill that is not paid. Service role only.';

-- ── 3. The one door that pays: the same money, and the row ───────────────────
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
end $$;

-- create or replace keeps the grants (service_role only); said again here.
revoke all on function public.pay_bill_pay(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_pay(uuid, timestamptz) to service_role;
comment on function public.pay_bill_pay(uuid, timestamptz) is
  'MESITA-5452/5875/5809: the one door that sets a bill paid (cash or credits; a card bill answers card_pending). Under the guest''s wallet_lock and then the place''s wallet_purchase_cap lock (the one wallet_open_purchase''s Welcome first-timer check reads under), it marks the bill''s payment row paid, writes the credit spend, sets the bill paid, grants a cash bill''s cashback and writes the guest''s one bill_paid notification (pay_bill_notify_paid). Called by pay_bill_accept, pay_bill_receive and pay_bill_cash_receive. Service role only.';
