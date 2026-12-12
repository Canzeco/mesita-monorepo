-- MESITA-6775: taking a gift link back first pays off what a refund or a lost
-- dispute could not take back.
--
-- The hole (code read 2026-12-11): wallet_refund_purchase reverses only the
-- guest's Available credit at the place and books the rest uncovered
-- (needs_review). Credit the guest had moved into an open gift link is not
-- Available, so a refund or lost dispute skipped it, and wallet_take_back_gift
-- then returned it with no check: buy, wait out the gift window, send it all
-- to a link you keep, charge the card back, take the link back, and you hold
-- both the money and the credit.
--
-- Fix (the issue's second option, the smaller one): wallet_take_back_gift,
-- under the sender's wallet_lock, writes its gift_back and then reverses out
-- of it what the sender's purchases at that place (same currency, same
-- universe) still show uncovered, oldest purchase first, up to the link's
-- amount. Each reversal names its purchase (reason 'gift_back') and moves the
-- same cents from uncovered_cents to that purchase's reversals, so every sum
-- the refund, the closure cancel and the dispute claim read (reversals +
-- uncovered, price + bonus - uncovered + reversals) stays the same. A purchase
-- whose uncovered reaches 0 leaves needs_review for the status the refund
-- would have written (refunded, partly_refunded). The link's gift_back is
-- never fully cancelled by more than its own amount, so Available never goes
-- below zero.
--
-- Lock order: a refund locks its purchase row, then wallet_lock. The take-back
-- locks the gift row, then the sender's uncovered purchases at the place (in
-- id order), then wallet_lock, so it never holds wallet_lock while waiting on
-- a purchase a refund holds. A refund that commits uncovered while the
-- take-back waits for wallet_lock is read again after the lock.
--
-- Additive: the reversal reason check gains 'gift_back'; one function body
-- replaced with the same signature (grants and comment kept, comment updated).
-- Live search_path of the old body: public; the new one pins
-- pg_catalog, public, pg_temp (MESITA-6412).
--
-- Rollback: re-run wallet_take_back_gift from 20261109105400_wallet_send_credit.sql
-- and the reason check from 20270126104400_closure_refund.sql (only once no
-- entry carries reason 'gift_back').

alter table public.wallet_entries drop constraint wallet_entries_reason_chk;
alter table public.wallet_entries add constraint wallet_entries_reason_chk
  check (reason is null
    or (kind = 'reversal' and reason = any (array['refund', 'dispute_lost', 'credit_refund', 'closure', 'gift_back']))
    or (kind = 'cashback' and reason = any (array['welcome', 'returning'])));

create or replace function public.wallet_take_back_gift(p_gift_id uuid, p_sender_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_gifts;
  p public.wallet_purchases;
  v_left integer;
  v_take integer;
  v_recovered integer := 0;
  v_now timestamptz := now();
begin
  if p_sender_id is null or p_gift_id is null then
    raise exception 'wallet_take_back_gift: gift and sender are required';
  end if;

  select * into v from public.wallet_gifts where id = p_gift_id and sender_id = p_sender_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if v.status = 'taken_back' then
    return jsonb_build_object('ok', true, 'outcome', 'already_taken_back', 'gift_id', v.id,
      'amount_cents', v.amount_cents, 'currency', v.currency);
  end if;
  if v.status = 'claimed' then
    return jsonb_build_object('ok', false, 'code', 'claimed');
  end if;

  -- MESITA-6775: the purchases a refund left short, locked before
  -- wallet_lock (a refund takes its purchase row first, then wallet_lock).
  perform 1 from public.wallet_purchases
    where consumer_id = p_sender_id and place_id = v.place_id
      and currency = v.currency and livemode = v.livemode
      and uncovered_cents > 0
    order by id
    for update;

  perform public.wallet_lock(p_sender_id, v.place_id);

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_sender_id, v.place_id, 'gift_back', v.amount_cents, v.currency, v.id, v.livemode, v_now);

  -- MESITA-6775: the credit coming back first pays what a refund or a lost
  -- dispute could not take back at this place, oldest purchase first. Read
  -- after wallet_lock, so a refund that just committed is seen.
  v_left := v.amount_cents;
  for p in
    select * from public.wallet_purchases
     where consumer_id = p_sender_id and place_id = v.place_id
       and currency = v.currency and livemode = v.livemode
       and uncovered_cents > 0
     order by paid_at nulls last, created_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, p.uncovered_cents);
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (p_sender_id, v.place_id, 'reversal', -v_take, v.currency, p.id, v.livemode, v_now, 'gift_back');
    update public.wallet_purchases
       set uncovered_cents = uncovered_cents - v_take,
           status = case
             when status <> 'needs_review' or uncovered_cents - v_take > 0 then status
             when refunded_cents >= amount_cents then 'refunded'
             when refunded_cents > 0 then 'partly_refunded'
             else status end,
           updated_at = v_now
     where id = p.id;
    v_left := v_left - v_take;
    v_recovered := v_recovered + v_take;
  end loop;

  update public.wallet_gifts set status = 'taken_back', taken_back_at = v_now where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'taken_back', 'gift_id', v.id,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'recovered_cents', v_recovered);
end;
$function$;

revoke all on function public.wallet_take_back_gift(uuid, uuid) from public, anon, authenticated;
grant execute on function public.wallet_take_back_gift(uuid, uuid) to service_role;

comment on function public.wallet_take_back_gift(uuid, uuid) is
  'MESITA-3292 Wallet: the sender undoes an open gift link: one gift_back entry, Available at once, and the link reads taken_back. MESITA-6775: what the sender''s purchases at the place still show uncovered (a refund or lost dispute that found the credit in the link) is reversed out of it first, oldest purchase first, up to the link''s amount (recovered_cents). A claimed link answers claimed; a second take-back answers already_taken_back. Service role only.';
