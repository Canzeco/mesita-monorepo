-- MESITA-6603: wallet_closure_cancel and wallet_refund_purchase read the
-- wallet at clock_timestamp() once wallet_lock is held, as wallet_send_credit
-- does (and pay_bill_* since MESITA-6600).
--
-- The race (audit 2026-12-10): both functions waited on wallet_lock and then
-- read Available at now(), the transaction's start. A wallet_send_credit that
-- held the lock first commits its gift_out with available_at = its own, later,
-- now(); read at the earlier time that debit counts as pending, so Available
-- reads the gifted credit as still there. The closure cancel (and a refund's
-- landed part) is capped by that Available, so the reversal could push the
-- guest's ledger below zero, which the closure cancel promises never to do.
--
-- Fix, the MESITA-6600 pattern: right after wallet_lock,
-- v_read_at := greatest(v_now, clock_timestamp()), and every read of the
-- wallet (the wallet_balance call and each "still pending?" test) uses it.
-- What the call writes (the reversals' available_at, paid_at, updated_at)
-- stays v_now, the call's start: a reversal so dated is landed at v_read_at
-- too, so Available never sees a debit that is still pending.
--
-- Bodies copied from the live definitions (pg_proc md5 matched on
-- 2026-12-10): wallet_closure_cancel from 20270126104400_closure_refund.sql,
-- wallet_refund_purchase from 20270130123701_refund_subtracts_bill_holds.sql
-- (MESITA-6602's bill-hold cap kept). Live search_path (pg_catalog, public,
-- pg_temp). Signatures unchanged, so grants and comments carry over.
--
-- Rollback: re-run both bodies from those two files.

create or replace function public.wallet_closure_cancel(p_purchase_id uuid, p_cents integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_purchases;
  v_closed timestamptz;
  v_left integer;
  v_want integer;
  v_pend integer;
  v_pend_at timestamptz;
  v_avail integer;
  v_later integer := 0;
  v_now_rev integer := 0;
  v_now timestamptz := now();
  v_read_at timestamptz;
begin
  if p_purchase_id is null or p_cents is null or p_cents < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select closed_at into v_closed from public.places where id = v.place_id;
  if v_closed is null then
    return jsonb_build_object('ok', false, 'code', 'place_open');
  end if;
  if v.consumer_id is null or v.paid_at is null then
    return jsonb_build_object('ok', true, 'cancelled_cents', 0);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  -- MESITA-6603: read the wallet at the clock, not at the transaction's
  -- start. A wallet_send_credit that won wallet_lock first committed its
  -- gift_out with available_at = its own later now(); read at this call's
  -- start that debit counts as pending, Available reads too high and the
  -- reversal capped by it could take the ledger below zero.
  v_read_at := greatest(v_now, clock_timestamp());

  v_left := v.amount_cents + coalesce(v.bonus_cents, 0) - v.uncovered_cents
          + coalesce((select sum(amount_cents) from public.wallet_entries
                       where purchase_id = v.id and kind = 'reversal'), 0);
  v_want := greatest(least(p_cents, v_left), 0);
  if v_want = 0 then
    return jsonb_build_object('ok', true, 'cancelled_cents', 0);
  end if;

  -- What of this purchase is still pending (its bonus not landed, net of the
  -- reversals already dated with it), and when it lands.
  select greatest(coalesce(sum(amount_cents), 0), 0)::integer, min(available_at)
    into v_pend, v_pend_at
    from public.wallet_entries
   where purchase_id = v.id and available_at > v_read_at;
  v_later := least(v_want, v_pend);
  if v_later > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (v.consumer_id, v.place_id, 'reversal', -v_later, v.currency, v.id, v.livemode, v_pend_at, 'closure');
  end if;

  select greatest(available_cents, 0) into v_avail
    from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, v_read_at);
  v_now_rev := least(v_want - v_later, coalesce(v_avail, 0));
  if v_now_rev > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (v.consumer_id, v.place_id, 'reversal', -v_now_rev, v.currency, v.id, v.livemode, v_now, 'closure');
  end if;

  update public.wallet_purchases set updated_at = v_now where id = v.id;
  return jsonb_build_object('ok', true, 'cancelled_cents', v_later + v_now_rev);
end;
$function$;

create or replace function public.wallet_refund_purchase(p_purchase_id uuid, p_amount_refunded integer, p_reason text default 'refund')
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_purchases;
  v_new_refunded integer;
  v_delta integer;
  v_target integer;
  v_done integer;
  v_to_reverse integer;
  v_bonus_want integer;
  v_paid_want integer;
  v_bonus_rev integer := 0;
  v_paid_rev integer := 0;
  v_avail integer;
  v_reversed integer;
  v_status text;
  v_fee_refunded integer;
  v_paid_at timestamptz;
  v_credited boolean;
  v_bonus_at timestamptz;
  v_bill_held integer;
  v_now timestamptz := now();
  v_read_at timestamptz;
begin
  if p_amount_refunded is null or p_amount_refunded < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if p_reason is null or p_reason not in ('refund', 'dispute_lost') then
    return jsonb_build_object('ok', false, 'code', 'bad_reason');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status not in ('paid', 'refunded', 'partly_refunded', 'needs_review') then
    return jsonb_build_object('ok', false, 'code', 'not_paid');
  end if;
  v_new_refunded := least(p_amount_refunded, v.amount_cents);
  v_delta := v_new_refunded - v.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object('ok', true, 'outcome', 'already_applied', 'refunded_cents', v.refunded_cents);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  -- MESITA-6603: read the wallet at the clock, not at the transaction's
  -- start, as wallet_send_credit does: a gift_out committed by the holder of
  -- wallet_lock is dated at its own later now() and must count as spent here.
  v_read_at := greatest(v_now, clock_timestamp());

  if v.fee_collected = 'application_fee' then
    -- MESITA-5609: the charge carried Mesita's fee. What came back of it is
    -- Stripe's to say (wallet_fee_returned), never this refund's share: a
    -- refund made on the place's Stripe account and a lost dispute return
    -- none. The row is locked above, so the value read is the value kept.
    v_fee_refunded := v.fee_refunded_cents;
  else
    -- MESITA-3461: the refunded share owes no fee; a full refund owes none.
    v_fee_refunded := case
      when v.amount_cents <= 0 or v_new_refunded >= v.amount_cents then v.application_fee_cents
      else (v.application_fee_cents * v_new_refunded) / v.amount_cents end;
    v_fee_refunded := least(greatest(v.fee_refunded_cents, v_fee_refunded), v.application_fee_cents);
  end if;

  -- What should be gone in total once this refund is applied, minus what is
  -- already gone (reversed or recorded uncovered).
  v_target := v_new_refunded + (v.bonus_cents * v_new_refunded) / v.amount_cents;
  v_done := coalesce((select -sum(amount_cents) from public.wallet_entries
                       where purchase_id = v.id and kind = 'reversal'), 0) + v.uncovered_cents;
  v_to_reverse := greatest(v_target - v_done, 0);
  -- MESITA-6205: a purchase that never put credit on the ledger (needs_review
  -- on a given-up row, paid_at null) has nothing of its own to reverse. Without
  -- this the refund would take the guest's other credit at the place, or book
  -- an uncovered amount for credit that never existed. The refund is recorded
  -- (refunded_cents, status) with zero reversal and zero uncovered.
  v_credited := exists (select 1 from public.wallet_entries
                         where purchase_id = v.id and amount_cents > 0
                           and kind in ('voucher', 'prepay', 'bonus'));
  if not v_credited then
    v_to_reverse := 0;
  end if;

  -- This refund's share per part: X of what was paid, X x bonus / price of
  -- the bonus (the bonus share of the earlier refunds is already done).
  v_bonus_want := least(greatest((v.bonus_cents * v_new_refunded) / v.amount_cents
                                 - (v.bonus_cents * v.refunded_cents) / v.amount_cents, 0),
                        v.bonus_cents, v_to_reverse);
  v_paid_want := v_to_reverse - v_bonus_want;

  select min(available_at) into v_paid_at from public.wallet_entries
   where purchase_id = v.id and kind in ('voucher', 'prepay') and amount_cents > 0;
  select min(available_at) into v_bonus_at from public.wallet_entries
   where purchase_id = v.id and kind = 'bonus' and amount_cents > 0;

  select greatest(available_cents, 0) into v_avail
    from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, v_read_at);
  -- MESITA-6602: credit an open or opening payment (an accepted bill) holds is
  -- spoken for: pay_bill_pay will spend it without a balance check. Landed
  -- credit reverses only out of what those holds leave; the rest is booked
  -- uncovered (needs_review) below, the same as credit the guest already spent.
  -- Only payment holds are subtracted, never the dispute hold wallet_balance
  -- also counts: that one stands on the disputed purchase, which may be this one.
  select coalesce(sum(credit_cents), 0)::integer into v_bill_held
    from public.wallet_payments
   where consumer_id = v.consumer_id and place_id = v.place_id
     and currency = v.currency and livemode = v.livemode
     and status in ('opening', 'open');
  v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);

  -- MESITA-5145: each part on its own. Still pending, the part's reversal
  -- lands with it (capped by this purchase's own part), so it never eats
  -- other credit and Available never dips below zero. Landed, it reverses
  -- now, capped by what is available now (after the bonus part's).
  if v_bonus_want > 0 then
    if v_bonus_at is not null and v_bonus_at > v_read_at then
      v_bonus_rev := v_bonus_want;
    else
      v_bonus_rev := least(v_bonus_want, v_avail);
      v_avail := v_avail - v_bonus_rev;
      v_bonus_at := v_now;
    end if;
    if v_bonus_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_bonus_rev, v.currency, v.id, v.livemode, v_bonus_at, p_reason);
    end if;
  end if;
  if v_paid_want > 0 then
    if v_paid_at is not null and v_paid_at > v_read_at then
      v_paid_rev := v_paid_want;
    else
      v_paid_rev := least(v_paid_want, v_avail);
      v_paid_at := v_now;
    end if;
    if v_paid_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_paid_rev, v.currency, v.id, v.livemode, v_paid_at, p_reason);
    end if;
  end if;
  v_reversed := v_bonus_rev + v_paid_rev;

  v_status := case
    when v.uncovered_cents + (v_to_reverse - v_reversed) > 0 then 'needs_review'
    when v_new_refunded >= v.amount_cents then 'refunded'
    else 'partly_refunded'
  end;
  update public.wallet_purchases
     set refunded_cents = v_new_refunded,
         uncovered_cents = uncovered_cents + (v_to_reverse - v_reversed),
         fee_refunded_cents = v_fee_refunded,
         status = v_status,
         -- MESITA-6205: a refund proves the payment arrived; a refunded row
         -- always carries paid_at (wallet_purchases_paid_at_chk).
         paid_at = case when v_credited then paid_at else coalesce(paid_at, v_now) end,
         updated_at = now()
   where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'applied', 'delta_cents', v_delta,
    'reversed_cents', v_reversed, 'uncovered_cents', v_to_reverse - v_reversed, 'status', v_status,
    'bonus_reversed_cents', v_bonus_rev, 'paid_reversed_cents', v_paid_rev);
end;
$function$;
