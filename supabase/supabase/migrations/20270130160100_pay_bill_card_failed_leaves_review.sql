-- MESITA-6660: pay_bill_card_failed leaves a row in needs_review, and its
-- bill, alone. A late payment_intent.canceled (wallet_release_payment, from
-- the Connect receiver or the settle cron) on a card row the cron already
-- gave up on sent the bill back to `sent` at version + 1 while the row stayed
-- needs_review and the bill kept needs_review_at. Now it answers
-- needs_review (wallet_release_payment reads that as `unchanged`), the way
-- the release door already treats every other row in review: Mesita
-- settles it. Dormant behind pay_cards, Off for every place.
--
-- A row Mesita put back to open (Admin › Money issues, Retry settle) that
-- Stripe then cancels does reopen the bill, and the reopen now clears the
-- bill's needs_review_at too, so the next card try never reads "checking".
--
-- Body copied from 20270130160000_pay_bill_by_card.sql; the changes are the
-- needs_review return and needs_review_at = null on the reopen. Signature unchanged, so its grants carry over.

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
  -- MESITA-6660: a row in review is Mesita's (the cron gave up on it, or
  -- its charge came late): a cancel that arrives after leaves the row and
  -- its bill as they are, as wallet_release_payment leaves any other row
  -- in review. Never a bill back at `sent` with a row still in review.
  if w.status = 'needs_review' then
    return jsonb_build_object('ok', false, 'code', 'needs_review', 'bill_id', b.id);
  end if;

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
         received_version = null, received_at = null, received_key_hash = null, needs_review_at = null,
         updated_at = p_now
   where id = b.id;
  raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'sent', 'card', 'failed');
  return jsonb_build_object('ok', true, 'outcome', 'reopened', 'bill_id', b.id, 'status', 'sent', 'version', b.version + 1);
end $$;
comment on function public.pay_bill_card_failed(uuid, uuid, text, timestamptz) is
  'MESITA-6653/6660: Stripe said no to a card bill''s PaymentIntent. Under pay_bill_lock and wallet_lock: the card row fails (the credit is free) and the bill goes back to sent at version + 1, or ends as the timer''s past its clock. A paid row is never failed (paid); a row in review and its bill are left alone (needs_review); any other state is a replay (already). Service role only.';
