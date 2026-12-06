-- MESITA-6233 — a pending refund attempt that nobody finished can be taken over.
--
-- MESITA-6199 made one pending or done wallet_refund_attempts row per
-- (row, target) the whole claim. A row left pending (the EF died after the
-- claim, or the Stripe call ended in an ambiguous error: network, timeout,
-- 5xx) then answered refund_in_progress for its target forever.
--
-- wallet_refund_begin now lets a new attempt take over such a row once it has
-- been pending for 15 minutes with no update. The takeover is a
-- compare-and-set on that one row (status pending and updated_at old enough):
-- one caller wins and refreshes updated_at, any other, or a repeat inside the
-- next 15 minutes, answers refund_in_progress. It reuses the row, so the
-- attempt id, the amount and the count of failed tries are the ones the first
-- call used, and the caller sends Stripe the same Idempotency-Key: a first call
-- that did reach Stripe replays as the same refund, never a second one. The
-- answer adds taken_over, amount_cents (the row's own) and age_seconds (since
-- the row was created: Stripe keeps a key for 24 hours, so the caller
-- reconciles an older row against Stripe's refunds before it resends).
--
-- Additive: one function replaced under the same signature and grants; no
-- table, column or index change. Rows and callers from before are unaffected:
-- the new keys of the answer are extra.
--
-- Rollback: re-run wallet_refund_begin from 20270126101000_refund_attempt_claim.sql.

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
 set search_path to 'public'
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
      v_spent := greatest(0, v_owed - greatest(0, coalesce(v_bal.available_cents, 0) + coalesce(v_bal.pending_cents, 0)));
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
  'MESITA-6199 Wallet: claims one Stripe refund attempt for a purchase or a payment, at the cumulative refunded amount it takes the row to. Under wallet_lock; with p_check_spent a purchase whose credit the guest already spent answers credit_spent (spent_cents) and writes nothing; a target with a done attempt, or a pending one touched in the last 15 minutes, answers refund_in_progress; a pending one idle longer is taken over (MESITA-6233: compare-and-set, one winner, same attempt id, amount and tries, taken_over true, age_seconds since created); otherwise the new attempt id and the count of failed attempts at this target. Service role only.';
