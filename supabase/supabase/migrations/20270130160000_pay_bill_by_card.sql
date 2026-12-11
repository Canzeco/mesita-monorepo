-- MESITA-6653 (6645 E): Pay Bill by card through Mesita, DORMANT behind
-- place_settings.pay_cards (Mesita Payments), Off for every place today.
--
-- A card bill is a direct charge on the place's connected account (the
-- voucher's machinery): the restaurant is merchant of record and pays only
-- Stripe's fee; Mesita's fee is 0 (no application fee, application_fee_cents
-- 0, fee_collected the column default 'invoice', which bills nothing since
-- MESITA-5423).
--
--   consumer-bill-answer { action: accept, tender: card }
--     → pay_bill_accept_card   holds the credit, opens ONE wallet_payments
--                              row (part card) and sets charging_at: the
--                              ticket reads `confirming`, so pay_bill_end,
--                              the timer and the silent sweep never end it
--     → Stripe (the EF)        clone the saved card to the place, create the
--                              PaymentIntent (key billcard-pi:<bill>:<version>),
--                              name it on the row, confirm
--   Stripe answers, by any of the three settle paths (the Connect receiver,
--   the settle cron, the guest's poll), through the two doors they already call:
--     wallet_settle_payment    a card bill's row → pay_bill_card_paid
--     wallet_release_payment   a card bill's row → pay_bill_card_failed
--
-- pay_bill_card_paid    replay-safe: marks the row paid, writes the credit
--                       spend, then pay_bill_pay (bill paid, cashback,
--                       bill_paid notice). Money for a row already let go is
--                       never lost: needs_review (late_completion).
-- pay_bill_card_failed  replay-safe: the row fails (the credit is free) and
--                       the bill goes back to `sent` at version + 1 (a new
--                       idempotency key), so the guest can try another card
--                       or pay at the table. Past its clock it ends as the
--                       timer's instead.
--
-- Also here: pay_bill_pay pays a card bill only once its card row is paid,
-- and grants the card's cashback as a cash bill's; pay_bill_receive refuses
-- (confirming) a card bill instead of raising; wallet_give_up stamps a card
-- bill needs_review_at when the cron gives up on its row.
--
-- Bodies copied from the live definitions (2026-12-11): pay_bill_pay from
-- 20270126093800_bill_paid_notification.sql, pay_bill_receive from
-- 20270130123700_pay_bill_quote_at_clock.sql, wallet_settle_payment from
-- 20261204140000_bills_contract.sql, wallet_release_payment from
-- 20261108010000_w2b_card_part.sql, wallet_give_up from
-- 20261108010000_w2b_card_part.sql; search_path the live one. Signatures of
-- the replaced functions are unchanged, so their grants carry over.

-- ── The guest's Pay by card ────────────────────────────────────────────────

-- The card row's request id: one per bill and version, so the same Pay finds
-- the same row and a retry after a failed card (version + 1) opens a new one.
create or replace function public.pay_bill_card_request(p_bill_id uuid, p_version integer)
returns uuid language sql immutable set search_path = pg_catalog, public, pg_temp as $$
  select md5('billcard:' || p_bill_id::text || ':' || p_version::text)::uuid
$$;
revoke all on function public.pay_bill_card_request(uuid, integer) from public, anon, authenticated;
grant execute on function public.pay_bill_card_request(uuid, integer) to service_role;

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
  insert into public.wallet_payments (
    consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
    currency, status, request_id, livemode, expires_at, part, bill_id, stripe_account_id,
    application_fee_cents)
  values (
    b.consumer_id, b.place_id, b.bill_cents, v_credit, v_outside_bill, 0, b.tip_cents,
    b.currency, 'open', public.pay_bill_card_request(b.id, b.version), b.livemode,
    greatest(b.deadline_at, p_now + interval '15 minutes'), 'card', b.id, p_stripe_account, 0)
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
  'MESITA-6653: the guest''s Pay by card on a sent bill, only while the place''s pay_cards is On and p_stripe_account charges for it. Holds the credit on ONE wallet_payments row (part card, no application fee) and sets charging_at, so nothing ends the ticket until Stripe answers. Refuses a card part under Stripe''s minimum (card_minimum), a bill the waiter already received (received) and one credit covers (nothing_to_charge). The same version again replays the same row. Service role only.';

-- ── Stripe said paid ───────────────────────────────────────────────────────

create or replace function public.pay_bill_card_paid(
  p_bill_id uuid, p_payment_id uuid, p_payment_intent text, p_now timestamptz default now())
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

  if w.paid_at is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid', 'payment_id', w.id, 'bill_id', b.id,
      'status', w.status, 'credit_cents', w.credit_cents, 'card_cents', w.card_cents, 'tip_cents', w.tip_cents,
      'currency', w.currency, 'paid_at', w.paid_at, 'proof_token', w.proof_token);
  end if;
  -- Money for a payment already let go (a failed card, the cron's cancel
  -- that lost the race, a bill since paid another way): never lost, flagged.
  if w.status not in ('opening', 'open') or b.status <> 'accepted' or b.tender is distinct from 'card' then
    update public.wallet_payments
       set stripe_error = 'late_completion', status = 'needs_review', updated_at = now(),
           stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_payment_intent)
     where id = w.id;
    update public.pay_bills set needs_review_at = coalesce(needs_review_at, p_now) where id = b.id;
    raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'payment_id', w.id, 'card', 'late_completion');
    return jsonb_build_object('ok', true, 'outcome', 'late_completion', 'payment_id', w.id, 'bill_id', b.id, 'was', w.status);
  end if;

  update public.wallet_payments
     set status = 'paid', paid_at = p_now, updated_at = now(), stripe_error = null,
         stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_payment_intent)
   where id = w.id;
  if w.credit_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
    values (w.consumer_id, w.place_id, 'spend', -w.credit_cents, w.currency, w.id, w.livemode, p_now);
  end if;
  r := public.pay_bill_pay(b.id, p_now);
  if (r->>'ok')::boolean is not true then raise exception 'card_paid_pay:%', r->>'code'; end if;

  return jsonb_build_object('ok', true, 'outcome', 'paid', 'payment_id', w.id, 'bill_id', b.id, 'status', 'paid',
    'credit_cents', w.credit_cents, 'card_cents', w.card_cents, 'tip_cents', w.tip_cents,
    'currency', w.currency, 'paid_at', p_now, 'proof_token', w.proof_token);
end $$;
revoke all on function public.pay_bill_card_paid(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_card_paid(uuid, uuid, text, timestamptz) to service_role;
comment on function public.pay_bill_card_paid(uuid, uuid, text, timestamptz) is
  'MESITA-6653: Stripe said a card bill''s PaymentIntent succeeded. Under pay_bill_lock and wallet_lock (pay_bill_accept''s order): the card row paid, its credit spend written, then pay_bill_pay (bill paid, cashback, bill_paid notice). Replay-safe (already_paid). A row already let go, or a bill no longer charging by card, reads needs_review (late_completion): the money is never lost. Called through wallet_settle_payment. Service role only.';

-- ── Stripe said no (a decline, a cancel, a 3-D Secure left) ────────────────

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
     set status = 'sent', version = b.version + 1, tender = null, credit_cents = null, cash_cents = null,
         card_cents = null, held_at = null, charging_at = null, confirmed_key_hash = null,
         received_version = null, received_at = null, received_key_hash = null, updated_at = p_now
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'sent', 'card', 'failed');
  return jsonb_build_object('ok', true, 'outcome', 'reopened', 'bill_id', b.id, 'status', 'sent', 'version', b.version + 1);
end $$;
revoke all on function public.pay_bill_card_failed(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_card_failed(uuid, uuid, text, timestamptz) to service_role;
comment on function public.pay_bill_card_failed(uuid, uuid, text, timestamptz) is
  'MESITA-6653: a card bill''s charge failed (declined, cancelled, a 3-D Secure the guest left, no PaymentIntent in time). Under pay_bill_accept''s locks: the card row fails, so its held credit is free, and the bill goes back to sent at version + 1 (another card, or Pay at the table); past its clock it ends as the timer''s. Never fails a paid row. Replay-safe. Called by the EF and through wallet_release_payment. Service role only.';

-- ── pay_bill_pay: a card bill is paid once its card row is ─────────────────

create or replace function public.pay_bill_pay(p_bill_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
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
  -- MESITA-6653: a card bill closes only through pay_bill_card_paid, which
  -- marks its card row paid first. Every other door (the waiter's Receive,
  -- an accept) gets card_pending.
  if b.tender = 'card' and not exists (
       select 1 from public.wallet_payments x where x.bill_id = b.id and x.part = 'card' and x.paid_at is not null) then
    return jsonb_build_object('ok', false, 'code', 'card_pending');
  end if;

  -- A card bill's row is already paid (pay_bill_card_paid); a failed card
  -- row of an earlier version is never the one to pay.
  if b.tender is distinct from 'card' then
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
  end if;

  update public.pay_bills
     set status = 'paid', paid_at = p_now, charging_at = coalesce(charging_at, p_now), updated_at = p_now
   where id = b.id;

  -- The cashback (was the pay_tabs_grant_cashback trigger). MESITA-6653: the
  -- card part earns it as the cash part does (what was not credit, tip out).
  begin
    v_earn := case b.tender
      when 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents
      when 'card' then coalesce(b.card_cents, 0) - b.tip_cents
      else 0 end;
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
comment on function public.pay_bill_pay(uuid, timestamptz) is
  'MESITA-5452/5875/5809/6653: the one door that sets a bill paid (cash, credits, or a card bill whose card row pay_bill_card_paid already marked paid; otherwise card_pending). Under the guest''s wallet_lock and then the place''s wallet_purchase_cap lock (the one wallet_open_purchase''s Welcome first-timer check reads under), it marks the bill''s payment row paid, writes the credit spend, sets the bill paid, grants a cash or card bill''s cashback and writes the guest''s one bill_paid notification (pay_bill_notify_paid). Called by pay_bill_accept, pay_bill_receive, pay_bill_cash_receive and pay_bill_card_paid. Service role only.';

-- ── pay_bill_receive: the waiter's Receive on a card bill ──────────────────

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

-- ── The settle doors route a card bill's row ───────────────────────────────
-- The Connect receiver, the settle cron and the guest's poll already call
-- these two for every wallet_payments row; a card bill's row (part card,
-- bill_id set) goes to its bill's door instead, so the bill moves with it.

create or replace function public.wallet_settle_payment(p_payment_id uuid, p_payment_intent text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v public.wallet_payments;
  v_paid_at timestamptz := now();
  v_bill uuid;
  v_part text;
begin
  -- MESITA-6653: read before any lock, so the bill's door takes its locks
  -- in its own order (pay_bill_lock, wallet_lock, then the rows).
  select bill_id, part into v_bill, v_part from public.wallet_payments where id = p_payment_id;
  if v_bill is not null and v_part = 'card' then
    return public.pay_bill_card_paid(v_bill, p_payment_id, p_payment_intent, v_paid_at);
  end if;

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
end $$;

create or replace function public.wallet_release_payment(p_payment_id uuid, p_status text, p_error text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v public.wallet_payments;
  v_bill uuid;
  v_part text;
  r jsonb;
begin
  if p_status not in ('expired', 'failed') then
    return jsonb_build_object('ok', false, 'code', 'bad_status');
  end if;
  -- MESITA-6653: a card bill's row is released by its bill's door, which
  -- frees the credit and gives the bill back to the guest (or ends it).
  select bill_id, part into v_bill, v_part from public.wallet_payments where id = p_payment_id;
  if v_bill is not null and v_part = 'card' then
    r := public.pay_bill_card_failed(v_bill, p_payment_id, coalesce(p_error, p_status), now());
    if (r->>'ok')::boolean is not true then
      return jsonb_build_object('ok', true, 'outcome', 'unchanged', 'code', r->>'code');
    end if;
    return jsonb_build_object('ok', true, 'outcome', 'released', 'status', 'failed', 'bill', r->>'outcome');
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
end $$;

create or replace function public.wallet_give_up(p_kind text, p_row_id uuid, p_error text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_n integer;
begin
  if p_kind = 'purchase' then
    update public.wallet_purchases set status = 'needs_review', stripe_error = p_error, updated_at = now()
     where id = p_row_id and status in ('opening', 'open');
  elsif p_kind = 'payment' then
    update public.wallet_payments set status = 'needs_review', stripe_error = p_error, updated_at = now()
     where id = p_row_id and status in ('opening', 'open');
  else
    return jsonb_build_object('ok', false, 'code', 'bad_kind');
  end if;
  get diagnostics v_n = row_count;
  -- MESITA-6653: a card bill Stripe never answered for reads "checking" on
  -- both phones (needs_review_at) instead of a spinner; Mesita settles it.
  if p_kind = 'payment' and v_n > 0 then
    update public.pay_bills b set needs_review_at = coalesce(b.needs_review_at, now())
      from public.wallet_payments w
     where w.id = p_row_id and w.part = 'card' and b.id = w.bill_id and b.status = 'accepted';
  end if;
  return jsonb_build_object('ok', true, 'outcome', case when v_n = 0 then 'unchanged' else 'needs_review' end);
end $$;
