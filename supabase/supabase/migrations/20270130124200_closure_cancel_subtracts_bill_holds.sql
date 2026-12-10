-- MESITA-6616: wallet_closure_cancel subtracts the guest's open bill holds
-- from Available before it cancels landed credit, as wallet_refund_purchase
-- does since MESITA-6602.
--
-- The bug (audit 2026-12-10): a guest with MX$1,000 + MX$150 bonus and a
-- MX$100 gift (Available MX$1,250) accepts a bill that holds MX$200. The
-- place closes and the paid part is reversed; the closure cancel then capped
-- the bonus reversal by Available alone (MX$250) and took all MX$150, leaving
-- MX$100; the waiter closes the bill, pay_bill_pay writes -MX$200 without a
-- balance check, and the ledger ends at -MX$100.
--
-- Fix: right after the wallet_balance read, subtract sum(credit_cents) of the
-- guest's wallet_payments in 'opening'/'open' at that place, currency and
-- livemode (the MESITA-6602 block). Everything else is the body from
-- 20270130123800_wallet_cancel_refund_read_at_clock.sql, unchanged: lock
-- order (purchase row, then wallet_lock), clock read, security definer,
-- search_path. Signature unchanged, so grants and the comment carry over.
--
-- Rollback: re-run wallet_closure_cancel from 20270130123800.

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
  v_bill_held integer;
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
  -- MESITA-6616: credit an open or opening payment (an accepted bill) holds is
  -- spoken for: pay_bill_pay will spend it without a balance check. The landed
  -- part cancels only out of what those holds leave, as wallet_refund_purchase
  -- does since MESITA-6602. Only payment holds are subtracted, never the
  -- dispute hold wallet_balance also counts.
  select coalesce(sum(credit_cents), 0)::integer into v_bill_held
    from public.wallet_payments
   where consumer_id = v.consumer_id and place_id = v.place_id
     and currency = v.currency and livemode = v.livemode
     and status in ('opening', 'open');
  v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);
  v_now_rev := least(v_want - v_later, coalesce(v_avail, 0));
  if v_now_rev > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (v.consumer_id, v.place_id, 'reversal', -v_now_rev, v.currency, v.id, v.livemode, v_now, 'closure');
  end if;

  update public.wallet_purchases set updated_at = v_now where id = v.id;
  return jsonb_build_object('ok', true, 'cancelled_cents', v_later + v_now_rev);
end;
$function$;
