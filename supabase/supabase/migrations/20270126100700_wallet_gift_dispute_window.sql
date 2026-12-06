-- MESITA-6195 (Super Audit P1-db-security-1) — credit bought with a card
-- cannot be gifted away while its dispute window is open.
--
-- Before: wallet_send_credit moved any spendable credit into a gift link at
-- once. A guest could buy a voucher with a card, gift all of it to a friend,
-- and charge the card back: the dispute hold (MESITA-5578) and the refund
-- RPCs find nothing left to reverse at the sender, and the credit sits in a
-- friend's wallet.
--
-- Now: a balance rule, never per-lot tracking (MESITA-5644). Under wallet_lock
-- the most a guest can gift at a place is
--
--     spendable  minus  the face value still standing of the sender's own
--                       purchases at that place paid inside the window
--
-- (face value = price plus bonus, less what a refund or lost dispute already
-- took, the same figure wallet_dispute_hold_open holds). Anything above that
-- answers code insufficient, the code the EF already maps. The answer's
-- spendable_cents is the giftable amount, so the app's copy shows the number
-- the sender can actually send.
--
-- The window is app_config.money_config.gift_dispute_window_days, a whole
-- number of days; absent or not a whole number it is 90 (the same 90 days the
-- admin dispute counts use). Credit that is not a recent purchase (cashback,
-- older vouchers, gifts received) stays giftable.
--
-- Additive and idempotent: one function replaced with the same signature and
-- the same answers when the sender has no recent purchase; grants and comment
-- re-stated. Must land before money_config.sending_live is turned on in live
-- mode.

create or replace function public.wallet_send_credit(
  p_sender_id uuid, p_place_id uuid, p_amount_cents integer, p_currency text,
  p_livemode boolean, p_request_id uuid, p_token_hash text, p_max_open integer default 10,
  p_code_hash text default null, p_token_sealed text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_prior public.wallet_gifts;
  v_spendable integer;
  v_recent integer;
  v_window integer;
  v_open integer;
  v_id uuid;
  v_at timestamptz;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  if p_sender_id is null or p_request_id is null or p_token_hash is null then
    raise exception 'wallet_send_credit: sender, request_id and token_hash are required';
  end if;
  p_currency := lower(p_currency);

  perform public.wallet_lock(p_sender_id, p_place_id);

  select * into v_prior from public.wallet_gifts
   where sender_id = p_sender_id and request_id = p_request_id;
  if found then
    if v_prior.place_id = p_place_id and v_prior.amount_cents = p_amount_cents and v_prior.livemode = p_livemode then
      return jsonb_build_object('ok', true, 'outcome', 'already_sent', 'gift_id', v_prior.id,
        'status', v_prior.status, 'amount_cents', v_prior.amount_cents, 'currency', v_prior.currency,
        'created_at', v_prior.created_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken', 'gift_id', v_prior.id);
  end if;

  -- A short key is drawn at random: one already used by any gift, open or
  -- closed, is never handed out again (MESITA-4390).
  if exists (select 1 from public.wallet_gifts where token_hash = p_token_hash) then
    return jsonb_build_object('ok', false, 'code', 'code_taken');
  end if;

  select count(*)::integer into v_open from public.wallet_gifts
   where sender_id = p_sender_id and place_id = p_place_id and status = 'open';
  if v_open >= p_max_open then
    return jsonb_build_object('ok', false, 'code', 'too_many_open', 'open', v_open);
  end if;

  -- Read at the clock, not at the transaction's start: a send that waited on
  -- the lock must see the gift_out of the one ahead of it, whose available_at
  -- is a later now() than this call's own.
  select b.spendable_cents into v_spendable
    from public.wallet_balance(p_sender_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
  v_spendable := coalesce(v_spendable, 0);

  -- MESITA-6195: what the sender bought inside the dispute window cannot be
  -- gifted yet. A balance rule: it is subtracted from spendable, whatever
  -- the credit was spent on since.
  select coalesce((select (c.money_config ->> 'gift_dispute_window_days')::integer
                     from public.app_config c
                    where c.id = 1 and (c.money_config ->> 'gift_dispute_window_days') ~ '^[0-9]{1,4}$'), 90)
    into v_window;
  select coalesce(sum(greatest(
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0)
           - coalesce((select -sum(e.amount_cents) from public.wallet_entries e
                        where e.purchase_id = p.id and e.kind = 'reversal'), 0), 0)), 0)::integer
    into v_recent
    from public.wallet_purchases p
   where p.consumer_id = p_sender_id and p.place_id = p_place_id
     and p.currency = p_currency and p.livemode = p_livemode
     and p.status in ('paid', 'partly_refunded', 'needs_review')
     and coalesce(p.paid_at, p.created_at) > now() - make_interval(days => v_window);
  v_spendable := greatest(v_spendable - v_recent, 0);

  if p_amount_cents > v_spendable then
    return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', v_spendable);
  end if;

  insert into public.wallet_gifts (sender_id, place_id, amount_cents, currency, livemode, token_hash, code_hash, token_sealed, request_id)
  values (p_sender_id, p_place_id, p_amount_cents, p_currency, p_livemode, p_token_hash, p_code_hash, p_token_sealed, p_request_id)
  returning id, created_at into v_id, v_at;

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_sender_id, p_place_id, 'gift_out', -p_amount_cents, p_currency, v_id, p_livemode, now());

  return jsonb_build_object('ok', true, 'outcome', 'sent', 'gift_id', v_id, 'status', 'open',
    'amount_cents', p_amount_cents, 'currency', p_currency, 'created_at', v_at);
end;
$function$;

revoke all on function public.wallet_send_credit(uuid, uuid, integer, text, boolean, uuid, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.wallet_send_credit(uuid, uuid, integer, text, boolean, uuid, text, integer, text, text) to service_role;

comment on function public.wallet_send_credit(uuid, uuid, integer, text, boolean, uuid, text, integer, text, text) is
  'MESITA-3292 Wallet: a guest sends spendable credit at one place as a one-time link. Under wallet_lock: a replayed request_id (same place, amount, livemode) answers already_sent; any other use answers taken; a key hash any gift ever had answers code_taken (MESITA-4390, the EF draws a new short key); more than p_max_open open links at the place answers too_many_open; more than spendable answers insufficient, where spendable here is the guest''s spendable credit less the face value still standing of their own purchases at the place paid inside the dispute window (money_config.gift_dispute_window_days, default 90; a balance rule, MESITA-6195); otherwise one open wallet_gifts row (token_sealed: the key sealed for its sender, MESITA-4390) and one gift_out entry. Service role only.';
