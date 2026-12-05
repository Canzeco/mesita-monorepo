-- MESITA-5609 (Genesis A6, point 18): the fee Mesita records as returned on a
-- refund or a lost dispute is the fee Stripe actually returned.
--
-- Before: wallet_refund_purchase wrote the refunded SHARE of the fee in
-- fee_refunded_cents on every refund it applied, whoever made it. On a charge
-- that carried Mesita's fee (fee_collected = 'application_fee', MESITA-5548)
-- that is only true of Mesita's own refund, which asks Stripe to return the
-- fee with the money. A refund the place makes in its own Stripe dashboard
-- and a lost dispute return no application fee (Stripe, Create direct
-- charges: "Application fees aren't automatically refunded when issuing a
-- refund"; only the platform returns one), so the ledger said Mesita gave
-- back a fee that it kept.
--
-- Now, on a charge that carried the fee:
--   · wallet_refund_purchase leaves fee_refunded_cents alone;
--   · wallet_fee_returned writes it: the cumulative amount Stripe says it
--     returned (the ApplicationFee's amount_refunded, read by the Edge
--     Functions in _shared/wallet/fee.ts). It only moves up, never past the
--     row's fee, and is replay-safe, so the refund door and the Connect
--     receiver may both call it, in either order.
-- A charge that carried no fee (fee_collected = 'invoice': every row while
-- money_config.collect_fee is off) keeps the share rule, byte for byte.
--
-- No row is rewritten: production holds no row marked 'application_fee'
-- (read 2026-12-04; the switch has never been on there). Additive and idempotent: one function replaced with the
-- same signature (the body is 20261129010000's but for the fee rule), one
-- new function.

create or replace function public.wallet_refund_purchase(p_purchase_id uuid, p_amount_refunded integer, p_reason text default 'refund')
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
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
  v_bonus_at timestamptz;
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
  v_avail := coalesce(v_avail, 0);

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
         updated_at = now()
   where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'applied', 'delta_cents', v_delta,
    'reversed_cents', v_reversed, 'uncovered_cents', v_to_reverse - v_reversed, 'status', v_status,
    'bonus_reversed_cents', v_bonus_rev, 'paid_reversed_cents', v_paid_rev);
end;
$function$;
revoke all on function public.wallet_refund_purchase(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.wallet_refund_purchase(uuid, integer, text) to service_role;

-- ── What Stripe returned of the fee ────────────────────────────────────────
-- p_fee_returned is cumulative, in the ledger's units: Stripe's
-- amount_refunded on the charge's application fee (a basket: this row's share
-- of it). The row keeps the highest amount it was ever told, capped at its
-- own fee, so two callers at once, a replay, or an older reading arriving
-- late all end on the same number.
create or replace function public.wallet_fee_returned(p_purchase_id uuid, p_fee_returned integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.wallet_purchases;
  v_new integer;
begin
  if p_fee_returned is null or p_fee_returned < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- A charge with no fee at it has none to return: its row keeps the share
  -- rule of wallet_refund_purchase.
  if v.fee_collected is distinct from 'application_fee' then
    return jsonb_build_object('ok', true, 'outcome', 'no_fee_at_charge', 'fee_refunded_cents', v.fee_refunded_cents);
  end if;
  v_new := least(greatest(v.fee_refunded_cents, p_fee_returned), v.application_fee_cents);
  if v_new = v.fee_refunded_cents then
    return jsonb_build_object('ok', true, 'outcome', 'already_applied', 'fee_refunded_cents', v.fee_refunded_cents);
  end if;
  update public.wallet_purchases
     set fee_refunded_cents = v_new, updated_at = now()
   where id = v.id;
  return jsonb_build_object('ok', true, 'outcome', 'recorded', 'fee_refunded_cents', v_new);
end;
$function$;
revoke all on function public.wallet_fee_returned(uuid, integer) from public, anon, authenticated;
grant execute on function public.wallet_fee_returned(uuid, integer) to service_role;

comment on function public.wallet_fee_returned(uuid, integer) is
  'MESITA-5609: records on a voucher purchase what Stripe returned of Mesita''s fee (cumulative; the ApplicationFee''s amount_refunded). Only on a row whose charge carried the fee (fee_collected = application_fee); only moves up, never past application_fee_cents. The one writer of fee_refunded_cents for those rows. EF-only.';
comment on column public.wallet_purchases.fee_refunded_cents is
  'What came back of application_fee_cents. On a charge that carried the fee (fee_collected = application_fee): what Stripe returned, written by wallet_fee_returned (MESITA-5609); a refund on the place''s Stripe account and a lost dispute return none. On any other row: the refunded share, written by wallet_refund_purchase (MESITA-3461).';
