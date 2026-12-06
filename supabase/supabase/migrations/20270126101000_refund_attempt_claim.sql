-- MESITA-6199 — one Stripe refund per target, claimed under the guest's wallet lock.
--
-- Until now every refund inserted a fresh wallet_refund_attempts row and used
-- its id as the Stripe Idempotency-Key, so a double tap or a retry (two reads
-- of the same refunded_cents) made two attempts and two refunds. Now:
--
--   target_refunded_cents  the row's cumulative refunded amount this attempt
--                          takes it to (refunded_cents + amount). A basket's
--                          attempt is recorded on one fixed row of the basket.
--   wallet_refund_attempts_target_once_idx
--                          at most one pending or done attempt per
--                          (row, target): the second tap is refused, a
--                          failed attempt frees the target for a retry.
--   wallet_refund_begin    claims the attempt. A purchase refund can also ask
--                          for the spent-credit check (p_check_spent): under
--                          wallet_lock, the credit the basket still owes
--                          against what the guest holds, refused credit_spent
--                          before any Stripe call. The credit-only part of a
--                          payment refund still inserts its own attempt row
--                          (no target).
--
-- Additive and idempotent: one nullable column, one partial unique index
-- (rows with no target are not in it), one new function. Rows written before
-- this have no target and are untouched. The EFs that call the function
-- deploy about five minutes after this applies; until then the old code
-- inserts its own rows, which the index does not see.
--
-- Rollback: drop function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean);
--           drop index public.wallet_refund_attempts_target_once_idx;
--           alter table public.wallet_refund_attempts drop column target_refunded_cents;

alter table public.wallet_refund_attempts
  add column if not exists target_refunded_cents integer check (target_refunded_cents > 0);

comment on column public.wallet_refund_attempts.target_refunded_cents is
  'MESITA-6199: the cumulative refunded_cents of the row (a basket: its fixed lead row) this attempt takes it to. Null on the credit-only part of a payment refund and on rows older than this column. At most one pending or done attempt per (row, target).';

create unique index if not exists wallet_refund_attempts_target_once_idx
  on public.wallet_refund_attempts ((coalesce(purchase_id, payment_id)), target_refunded_cents)
  where target_refunded_cents is not null and status in ('pending', 'done');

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

  -- Earlier failed attempts at this target: the Stripe key of a retry is new
  -- (a failed call is replayed by Stripe under its old key), the key of a
  -- repeat of a pending or done attempt never is.
  select count(*)::integer into v_tries
    from public.wallet_refund_attempts
   where coalesce(purchase_id, payment_id) = coalesce(p_purchase_id, p_payment_id)
     and target_refunded_cents = p_target_cents and status = 'failed';

  begin
    insert into public.wallet_refund_attempts (purchase_id, payment_id, amount_cents, target_refunded_cents, created_by)
    values (p_purchase_id, p_payment_id, p_amount_cents, p_target_cents, p_created_by)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'refund_in_progress');
  end;

  return jsonb_build_object('ok', true, 'attempt_id', v_id, 'tries', v_tries);
end;
$function$;

revoke all on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) from public, anon, authenticated;
grant execute on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) to service_role;

comment on function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean) is
  'MESITA-6199 Wallet: claims one Stripe refund attempt for a purchase or a payment, at the cumulative refunded amount it takes the row to. Under wallet_lock; with p_check_spent a purchase whose credit the guest already spent answers credit_spent (spent_cents) and writes nothing; a target with a pending or done attempt answers refund_in_progress; otherwise the new attempt id and the count of failed attempts at this target. Service role only.';
