-- MESITA-6355 — the closure refund: staff refund each guest of a place that
-- closed for good from the closure statement (Admin › Manage › Credit lines ›
-- All places › Statement › Refund).
--
-- admin-place-closure-refund refunds the guest's unspent paid money to the
-- card through the usual refund path (wallet_refund_begin, Stripe,
-- wallet_refund_purchase, which reverses the refunded price and its share of
-- the bonus). This function then cancels what is left of each purchase's
-- credit: the rest of the bonus, never paid out. One reversal per purchase,
-- reason 'closure'.
--
-- · wallet_entries_reason_chk: a reversal may carry reason 'closure'.
-- · wallet_closure_cancel(p_purchase_id, p_cents): only at a closed place
--   (places.closed_at set). Under the purchase's row lock and the guest's
--   wallet_lock it reverses at most p_cents, never more than the purchase's
--   credit still on the ledger (price + bonus − reversals − uncovered). A part
--   of it still pending (a bonus not landed yet) is reversed with it, at the
--   time it lands; the rest now, capped by what is available now, so
--   Available never goes below zero. A second call finds nothing left.
--
-- Additive: one constraint widened, one new function. Service role only.

alter table public.wallet_entries drop constraint wallet_entries_reason_chk;
alter table public.wallet_entries add constraint wallet_entries_reason_chk
  check (reason is null
    or (kind = 'reversal' and reason = any (array['refund', 'dispute_lost', 'credit_refund', 'closure']))
    or (kind = 'cashback' and reason = any (array['welcome', 'returning'])));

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
   where purchase_id = v.id and available_at > v_now;
  v_later := least(v_want, v_pend);
  if v_later > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (v.consumer_id, v.place_id, 'reversal', -v_later, v.currency, v.id, v.livemode, v_pend_at, 'closure');
  end if;

  select greatest(available_cents, 0) into v_avail
    from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, v_now);
  v_now_rev := least(v_want - v_later, coalesce(v_avail, 0));
  if v_now_rev > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (v.consumer_id, v.place_id, 'reversal', -v_now_rev, v.currency, v.id, v.livemode, v_now, 'closure');
  end if;

  update public.wallet_purchases set updated_at = v_now where id = v.id;
  return jsonb_build_object('ok', true, 'cancelled_cents', v_later + v_now_rev);
end;
$function$;
revoke all on function public.wallet_closure_cancel(uuid, integer) from public, anon, authenticated;
grant execute on function public.wallet_closure_cancel(uuid, integer) to service_role;
comment on function public.wallet_closure_cancel(uuid, integer) is
  'MESITA-6355: at a closed place only, cancels up to p_cents of one purchase''s credit still on the ledger (the bonus left after the closure refund), as reversal entries with reason closure: a pending part dated when it lands, the rest now capped by Available. Answers { ok, cancelled_cents } or place_open, not_found, bad_request. Called by admin-place-closure-refund. Service role only.';
