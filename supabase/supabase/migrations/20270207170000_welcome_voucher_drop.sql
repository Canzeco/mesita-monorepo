-- MESITA-7494 (step 2 of MESITA-7490): the Welcome voucher leaves the schema.
-- Pato, 2026-12-19: "complete remove and deprecate welcome voucher forever".
-- No Edge Function has read or written any of this since #7260.
-- Production held 0 wallet_purchases and 0 wallet_entries when this was
-- written; the block below refuses to run where a Welcome purchase exists,
-- because dropping its columns would change a guest's money record.
-- Rollback: 20261128230000, 20261129020000, 20261206100000, 20261208120000 and
-- 20270126091900 hold the columns, checks and indexes; 20270202000000 the
-- function.

do $$
begin
  if exists (select 1 from public.wallet_purchases where voucher = 'voucher_welcome' or welcome_phone_hash is not null) then
    raise exception 'MESITA-7494: a Welcome purchase exists; its record stays as it is';
  end if;
end
$$;

-- 1. The buy door: no Welcome rules, no phone hash. The rest is the function
--    as it ran, its patches (MESITA-7125, MESITA-7247, MESITA-7447) included.
create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_account uuid;
  v_limit bigint;
  v_lead uuid;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- MESITA-7123: the twin, the limit and the signature below are the open
  -- Commerce account's.
  v_account := internal.commerce_account_open_id(v_place);
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.commerce_account_id = v_account
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before an End cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
  -- MESITA-7108: a new owner has not signed the Commerce account yet, so the
  -- place sells no credit (vouchers and bids both open here). Its lines, its
  -- switches and the credit guests hold stay as they are.
  if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
              where c.commerce_account_id = v_account and c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
    v_limit := 0;
  end if;
  if v_limit is null or v_outstanding + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  -- MESITA-7247: and the guest's own limit here, under the same lock.
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
    end if;
  end;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window)
    returning id into v_lead;
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. It is the request_id
    -- of a buy already open: the caller resumes its own row.
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;

-- 2. The purchases: Welcome is no voucher, and its two once-only indexes go.
drop index if exists public.wallet_purchases_welcome_once_idx;
drop index if exists public.wallet_purchases_welcome_phone_once_idx;
alter table public.wallet_purchases drop constraint if exists wallet_purchases_welcome_phone_hash_shape;
-- contract-drop-ok: #7260
alter table public.wallet_purchases drop column if exists welcome_phone_hash;
alter table public.wallet_purchases drop constraint if exists wallet_purchases_voucher_check;
alter table public.wallet_purchases add constraint wallet_purchases_voucher_check
  check (voucher is null or voucher in ('voucher_200', 'voucher_1000', 'voucher_5000', 'bid'));

-- 3. The package row: three vouchers (Medium is off sale, its numbers stay).
alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_preview_order_check,
  drop constraint if exists cashback_defaults_ladder_check,
  drop constraint if exists cashback_defaults_bonus_range_check,
  drop constraint if exists cashback_defaults_price_mult_range_check,
  drop constraint if exists cashback_defaults_voucher_price_cap_check;

update public.cashback_defaults
   set preview_order = array_remove(preview_order, 'voucher_welcome'), updated_by = 'MESITA-7494', updated_at = now()
 where id;
alter table public.cashback_defaults
  alter column preview_order set default '{voucher_5000,voucher_200,voucher_1000}'::text[];

-- contract-drop-ok: #7260
alter table public.cashback_defaults drop column if exists welcome_bonus_bps;
-- contract-drop-ok: #7260
alter table public.cashback_defaults drop column if exists welcome_price_mult;

alter table public.cashback_defaults
  add constraint cashback_defaults_preview_order_check
    check (cardinality(preview_order) = 3 and array_ndims(preview_order) = 1
           and preview_order @> '{voucher_1000,voucher_200,voucher_5000}'::text[]),
  add constraint cashback_defaults_ladder_check
    check (small_bonus_bps <= medium_bonus_bps and medium_bonus_bps <= big_bonus_bps),
  add constraint cashback_defaults_bonus_range_check
    check (small_bonus_bps between 0 and 5000 and medium_bonus_bps between 0 and 5000 and big_bonus_bps between 0 and 5000),
  add constraint cashback_defaults_price_mult_range_check
    check (small_price_mult between 1 and 1000 and medium_price_mult between 1 and 1000 and big_price_mult between 1 and 1000),
  add constraint cashback_defaults_voucher_price_cap_check
    check (
      case
        when jsonb_typeof(voucher_base_cents) <> 'object' then true
        when jsonb_typeof(voucher_base_cents -> 'mxn') is distinct from 'number'
          or jsonb_typeof(voucher_base_cents -> 'usd') is distinct from 'number'
          or jsonb_typeof(voucher_base_cents -> 'cad') is distinct from 'number' then true
        else greatest((voucher_base_cents ->> 'mxn')::numeric, (voucher_base_cents ->> 'usd')::numeric,
                      (voucher_base_cents ->> 'cad')::numeric)
             * greatest(small_price_mult, medium_price_mult, big_price_mult)::numeric <= 99999999
      end);

comment on column public.cashback_defaults.preview_order is
  'MESITA-5158: the order a Prepay preview picks its one voucher in: the first of these the place sells. A permutation of voucher_5000 (Big), voucher_200 (Small), voucher_1000 (Medium, off sale).';
comment on column public.place_settings.prepayments is
  'MESITA-5134: derived: On exactly while one of voucher_200, voucher_1000, voucher_5000 is (the settings save writes it in the same update).';
