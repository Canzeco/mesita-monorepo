-- MESITA-5145: Prepay-only MVP (Pato, 2026-11-28, "SUPER CHANGE").
--
-- a. Cashback is off at every place, and the guard keeps it off: turning
--    place_payment_settings.loyalty_cards on raises `cashback_off:` before
--    any contract check. A switch, not a delete: bringing cashback back is
--    one migration that drops that first check. The cashback_defaults row is
--    left as it is (its 1-10 % CHECK still holds). Tabs already accepted
--    with a frozen pay_tabs.cashback_bps keep their grant
--    (pay_tab_grant_cashback reads the frozen rate before the switch); the
--    NOTICE below counts them.
-- b. What the guest paid is spendable at once; the bonus lands 3 hours later.
--    wallet_credit_purchase gains p_bonus_available_at; left out, the bonus
--    is never earlier than now + 3 hours. The 3-argument version is dropped
--    (an old Edge Function's 3-argument call resolves to the new one through
--    the default), and the revoke/grant is repeated on the new signature.
-- c. wallet_refund_purchase splits its reversal by part, each with its own
--    cap: a part still pending reverses at its own row's time (it lands with
--    it, so it never eats other credit); a landed part reverses now, capped
--    by what is available now. The rest is uncovered_cents, needs_review.
-- d. wallet_purchases.origin: where a purchase was started ('pay_bill' = the
--    Pay Bill offer), with a partial index for the bill's processing lock and
--    Admin's 30-day counts.

-- ── a. Cashback off ────────────────────────────────────────────────────────
do $$
declare
  v_places integer;
  v_frozen integer;
begin
  select count(*) into v_places from public.place_payment_settings where loyalty_cards;
  select count(*) into v_frozen from public.pay_tabs t
   where t.cashback_bps is not null and t.cashback_bps > 0
     and t.status <> 'paid'
     and not exists (select 1 from public.wallet_entries e where e.tab_id = t.id and e.kind = 'cashback');
  raise notice 'MESITA-5145: cashback off at % place(s); % accepted tab(s) keep their frozen grant', v_places, v_frozen;
end $$;

update public.place_payment_settings set loyalty_cards = false where loyalty_cards;

create or replace function public.place_payment_settings_loyalty_cards_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  turning_on boolean;
begin
  -- MESITA-5145: Cashback is off in the MVP. First, before any contract check.
  if new.loyalty_cards then
    raise exception 'cashback_off: Cashback is off in the MVP'
      using errcode = 'check_violation';
  end if;
  -- Checked only on the turn to On: an unrelated update never re-checks.
  if tg_op = 'INSERT' then
    turning_on := new.loyalty_cards or new.voucher_welcome or new.voucher_200 or new.voucher_1000 or new.voucher_5000;
  else
    turning_on := (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_welcome and not old.voucher_welcome)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000);
  end if;
  if turning_on and not exists (
    select 1 from public.loyalty_cards_contracts c
     where c.place_id = new.place_id and c.ended_at is null
  ) then
    raise exception 'loyalty_cards_unsigned: Offers need a signed credits agreement'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

comment on column public.place_payment_settings.loyalty_cards is
  'MESITA-5145: the Cashback switch, off at every place in the Prepay-only MVP; the guard raises cashback_off on any attempt to turn it on. Each voucher is its own switch.';

-- ── d. Where a purchase was started ────────────────────────────────────────
alter table public.wallet_purchases add column if not exists origin text;
alter table public.wallet_purchases drop constraint if exists wallet_purchases_origin_chk;
alter table public.wallet_purchases add constraint wallet_purchases_origin_chk
  check (origin is null or origin in ('pay_bill'));
create index if not exists wallet_purchases_origin_idx
  on public.wallet_purchases (place_id, consumer_id, created_at)
  where origin is not null;
comment on column public.wallet_purchases.origin is
  'MESITA-5145: where the purchase was started: pay_bill = the Pay Bill offer (bought to pay an open bill); null = anywhere else.';

-- The buy's rows carry the lead's origin (a basket's followers too). The
-- body is 20261128230000's with origin added.
create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_credit bigint;
  v_outstanding bigint;
  v_lead uuid;
  v_stage text := 'lead';
  r jsonb;
begin
  -- One buy at a time per place: the check and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', (p_lead ->> 'livemode')::boolean);
  if p_limit_cents is null or v_outstanding + v_credit > p_limit_cents then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', (p_lead ->> 'livemode')::boolean, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin')
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin');
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. On the lead it is
    -- the request_id (or Welcome's once index): the caller resumes; on a
    -- follower, Welcome bought meanwhile.
    return jsonb_build_object('ok', false, 'code', case when v_stage = 'lead' then 'duplicate' else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
revoke all on function public.wallet_open_purchase(jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.wallet_open_purchase(jsonb, jsonb, bigint) to service_role;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5134/5145: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within p_limit_cents; under a per-place advisory lock, so two buys cannot both pass. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';

-- ── b. Paid now, bonus in 3 hours ──────────────────────────────────────────
drop function if exists public.wallet_credit_purchase(uuid, text, timestamptz);

create or replace function public.wallet_credit_purchase(
  p_purchase_id uuid, p_payment_intent text, p_available_at timestamptz default null,
  p_bonus_available_at timestamptz default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.wallet_purchases;
  v_kind text;
  v_at timestamptz := coalesce(p_available_at, now());
  -- A Postgres default cannot name another parameter: worked out here, so a
  -- caller that leaves the bonus time out never gets the bonus early.
  v_bonus_at timestamptz := coalesce(p_bonus_available_at,
                                     greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status in ('paid', 'refunded', 'partly_refunded', 'needs_review') then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  update public.wallet_purchases
     set status = 'paid', paid_at = now(), updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
   where id = p_purchase_id;

  v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
  -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
  -- at its own time (3 hours after the charge).
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
  values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
  if v.bonus_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
  end if;

  return jsonb_build_object('ok', true, 'outcome', 'credited');
end;
$function$;
revoke all on function public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz) to service_role;

-- ── c. The refund split by part ────────────────────────────────────────────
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

  -- MESITA-3461: the refunded share owes no fee; a full refund owes none.
  v_fee_refunded := case
    when v.amount_cents <= 0 or v_new_refunded >= v.amount_cents then v.application_fee_cents
    else (v.application_fee_cents * v_new_refunded) / v.amount_cents end;
  v_fee_refunded := least(greatest(v.fee_refunded_cents, v_fee_refunded), v.application_fee_cents);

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

-- ── Admin › Credits Limit lists every place with an offer on ───────────────
-- Cashback is off, so the list's old filter (loyalty_cards) hid every place
-- selling vouchers. The body is 20261123140000's with the filter and the
-- loyalty_cards flag widened to any offer (same test as place_credit_limit_tier).
create or replace function public.admin_credit_limits(p_livemode boolean)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  with owed as (
    select place_id, currency, amount_cents::bigint as cents
      from public.wallet_entries where livemode = p_livemode
    union all
    select place_id, currency, amount_cents::bigint
      from public.wallet_gifts where livemode = p_livemode and status = 'open'
  ),
  totals as (
    select o.place_id, sum(o.cents)::bigint as outstanding_cents
      from owed o
      join public.places p on p.id = o.place_id and o.currency = lower(p.currency)
     group by o.place_id
  ),
  shown as (
    select p.id, p.currency, p.credit_limit_cents,
           coalesce(t.outstanding_cents, 0) as outstanding_cents,
           coalesce(s.loyalty_cards or s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000, false) as loyalty_cards
      from public.places p
      left join totals t on t.place_id = p.id
      left join public.place_payment_settings s on s.place_id = p.id
     where coalesce(t.outstanding_cents, 0) <> 0
        or coalesce(s.loyalty_cards or s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000, false)
  )
  select jsonb_build_object(
    'defaults', coalesce((select jsonb_agg(jsonb_build_object(
                    'currency', d.currency, 'limit_cents', d.limit_cents, 'updated_at', d.updated_at)
                    order by d.currency) from public.credit_limit_defaults d), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(jsonb_build_object(
                    'place_id', sh.id,
                    'place_name', coalesce(nullif(pp.name, ''), pp.google_name),
                    'currency', upper(sh.currency),
                    'outstanding_cents', sh.outstanding_cents,
                    'override_cents', sh.credit_limit_cents,
                    'limit_cents', (public.place_credit_limit_info(sh.id, p_livemode) ->> 'limit_cents')::bigint,
                    'loyalty_cards', sh.loyalty_cards,
                    'tier', public.place_credit_limit_info(sh.id, p_livemode) ->> 'tier',
                    'tier_limit_cents', (public.place_credit_limit_tier(sh.id, p_livemode) ->> 'limit_cents')::bigint,
                    'tier_name', public.place_credit_limit_tier(sh.id, p_livemode) ->> 'tier'))
                  from shown sh
                  left join public.place_profiles pp on pp.id = sh.id), '[]'::jsonb));
$function$;
comment on function public.admin_credit_limits(boolean) is
  'MESITA-3947/4732/4733/5145 (operator): Admin › Payments › Credits Limit in one universe (p_livemode): the default per currency, and every place holding credit or with an offer On (loyalty_cards in the answer = any offer On: Cashback or a voucher), with outstanding credit, its own limit (override_cents), the limit that binds (limit_cents) and its tier (tier: what binds; tier_limit_cents and tier_name: without its own limit). Read by admin-web-get-credits-limit. Service role only.';
