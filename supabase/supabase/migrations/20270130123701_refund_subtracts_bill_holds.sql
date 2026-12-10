-- MESITA-6602: a refund or a lost dispute no longer hands back credit an
-- accepted bill holds.
--
-- The hole (audit 2026-12-10): a guest with MX$1,000 accepts a MX$1,000
-- bill; pay_bill_accept holds it in wallet_payments (open) and writes no
-- spend. The purchase is then refunded in full (place's Stripe dashboard, a
-- lost dispute, an admin refund). wallet_refund_purchase capped the reversal
-- by available_cents, which does not subtract that hold, so it reversed all
-- MX$1,000 with uncovered 0. The waiter then closes the bill and pay_bill_pay
-- writes spend -1000 without a balance check: the ledger ends at -MX$1,000.
--
-- · wallet_refund_purchase: landed credit reverses only out of available
--   less the credit open or opening payments hold; the rest is booked
--   uncovered and the purchase goes to needs_review, as spent credit already
--   does. The guest's open bill is not touched: a waiter may be at the table.
-- · wallet_refund_begin: the p_check_spent test subtracts the same holds, so
--   an admin refund of held credit answers credit_spent before Stripe.
--
-- Only payment holds are subtracted, never the dispute hold wallet_balance
-- also counts (it stands on the disputed purchase itself).
--
-- Bodies copied from the live definitions (checked 2026-12-10):
-- wallet_refund_purchase from 20270126102500_refund_credit_cron_reconcile_fixes.sql,
-- wallet_refund_begin from 20270126103100_refund_attempt_stale_takeover.sql
-- with the live search_path (pg_catalog, public, pg_temp; MESITA-6412).
-- Signatures unchanged, grants carry over (re-stated for wallet_refund_begin).
--
-- Rollback: re-run both bodies from those two files (and the
-- wallet_refund_begin ALTER in 20270128200500).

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
    from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, v_now);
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
    if v_bonus_at is not null and v_bonus_at > v_now then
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
    if v_paid_at is not null and v_paid_at > v_now then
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

create or replace function public.wallet_refund_begin(
  p_purchase_id uuid,
  p_payment_id uuid,
  p_amount_cents integer,
  p_target_cents integer,
  p_created_by uuid,
  p_check_spent boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_consumer uuid;
  v_place uuid;
  v_currency text;
  v_livemode boolean;
  v_pi text;
  v_ids uuid[];
  v_owed integer;
  v_bal record;
  v_bill_held integer;
  v_spent integer;
  v_tries integer;
  v_id uuid;
  v_stale_after constant interval := interval '15 minutes';
  v_taken record;
  v_inserted boolean := true;
begin
  if (p_purchase_id is null) = (p_payment_id is null) or p_amount_cents is null or p_amount_cents <= 0
     or p_target_cents is null or p_target_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_input');
  end if;

  if p_purchase_id is not null then
    select consumer_id, place_id, currency, livemode, stripe_payment_intent_id
      into v_consumer, v_place, v_currency, v_livemode, v_pi
      from public.wallet_purchases where id = p_purchase_id;
  else
    select consumer_id, place_id, currency, livemode, null
      into v_consumer, v_place, v_currency, v_livemode, v_pi
      from public.wallet_payments where id = p_payment_id;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_consumer is not null then
    perform public.wallet_lock(v_consumer, v_place);
  end if;

  -- The credit the guest still owes back, against what they hold, read under
  -- the lock: a spend cannot slip in between this check and the claim.
  if p_check_spent and p_purchase_id is not null and v_consumer is not null then
    select coalesce(array_agg(id), array[p_purchase_id]) into v_ids
      from public.wallet_purchases
     where v_pi is not null and stripe_payment_intent_id = v_pi;
    if cardinality(v_ids) = 0 or not (p_purchase_id = any (v_ids)) then
      v_ids := array[p_purchase_id];
    end if;
    select greatest(0, coalesce(sum(amount_cents), 0))::integer into v_owed
      from public.wallet_entries
     where purchase_id = any (v_ids) and kind in ('prepay', 'voucher', 'bonus', 'reversal');
    if v_owed > 0 then
      select * into v_bal from public.wallet_balance(v_consumer, v_place, v_currency, v_livemode);
      -- MESITA-6602: credit an open or opening payment (an accepted bill)
      -- holds counts as spent: the waiter can still close that bill.
      select coalesce(sum(credit_cents), 0)::integer into v_bill_held
        from public.wallet_payments
       where consumer_id = v_consumer and place_id = v_place
         and currency = v_currency and livemode = v_livemode
         and status in ('opening', 'open');
      v_spent := greatest(0, v_owed - greatest(0, coalesce(v_bal.available_cents, 0) + coalesce(v_bal.pending_cents, 0) - v_bill_held));
      if v_spent > 0 then
        return jsonb_build_object('ok', false, 'code', 'credit_spent', 'spent_cents', v_spent, 'currency', v_currency);
      end if;
    end if;
  end if;

  -- Earlier failed attempts at this target: the Stripe key of a retry after a
  -- definite refusal is new, the key of a repeat or a takeover of a pending or
  -- done attempt never is (a failed attempt cannot gain a sibling while one is
  -- pending, so this count is the same for the whole life of the pending row).
  select count(*)::integer into v_tries
    from public.wallet_refund_attempts
   where coalesce(purchase_id, payment_id) = coalesce(p_purchase_id, p_payment_id)
     and target_refunded_cents = p_target_cents and status = 'failed';

  begin
    insert into public.wallet_refund_attempts (purchase_id, payment_id, amount_cents, target_refunded_cents, created_by)
    values (p_purchase_id, p_payment_id, p_amount_cents, p_target_cents, p_created_by)
    returning id into v_id;
  exception when unique_violation then
    v_inserted := false;
  end;

  if v_inserted then
    return jsonb_build_object('ok', true, 'attempt_id', v_id, 'tries', v_tries, 'taken_over', false,
                              'amount_cents', p_amount_cents, 'age_seconds', 0);
  end if;

  -- A pending or done attempt holds the target. Done: refused. Pending and
  -- idle for v_stale_after: one caller takes it over (the update re-checks the
  -- row under its row lock, so a second one finds it fresh and gets nothing).
  update public.wallet_refund_attempts
     set updated_at = now(), created_by = coalesce(p_created_by, created_by)
   where coalesce(purchase_id, payment_id) = coalesce(p_purchase_id, p_payment_id)
     and target_refunded_cents = p_target_cents
     and status = 'pending'
     and updated_at <= now() - v_stale_after
  returning id, amount_cents, extract(epoch from (now() - created_at))::integer as age_seconds into v_taken;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'refund_in_progress');
  end if;

  return jsonb_build_object('ok', true, 'attempt_id', v_taken.id, 'tries', v_tries, 'taken_over', true,
                            'amount_cents', v_taken.amount_cents, 'age_seconds', v_taken.age_seconds);
end;
$function$;

revoke all on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) from public, anon, authenticated;
grant execute on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) to service_role;

comment on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) is
  'MESITA-6199 Wallet: claims one Stripe refund attempt for a purchase or a payment, at the cumulative refunded amount it takes the row to. Under wallet_lock; with p_check_spent a purchase whose credit the guest already spent (MESITA-6602: or an open bill holds) answers credit_spent (spent_cents) and writes nothing; a target with a done attempt, or a pending one touched in the last 15 minutes, answers refund_in_progress; a pending one idle longer is taken over (MESITA-6233: compare-and-set, one winner, same attempt id, amount and tries, taken_over true, age_seconds since created); otherwise the new attempt id and the count of failed attempts at this target. Service role only.';
