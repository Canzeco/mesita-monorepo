-- MESITA-5783 — one Welcome per verified phone number per place (Genesis C1,
-- point 8; Pato, 2026-12-04): a second account on the same phone cannot
-- repeat it.
--
-- Before: Welcome was once per ACCOUNT per place
-- (wallet_purchases_welcome_once_idx on consumer and place). A verified phone
-- belongs to one account at a time (auth.users.phone is unique), but a guest
-- could verify a number, buy a Welcome, remove the number, verify it on a
-- second account and be a first-timer there again.
--
-- After, under the same `welcome_rules` flag as MESITA-5746:
--   · wallet_purchases.welcome_phone_hash: on a Welcome purchase opened under
--     the Welcome rules, a keyed hash (HMAC-SHA256, 64 lowercase hex) of the
--     buyer's verified E.164 number at the moment of purchase, computed by the
--     Edge Function (_shared/wallet/vouchers.ts welcomePhoneHash). Never the
--     number: the check refuses any other shape. NULL on every other voucher
--     and on every Welcome row that exists today (the number at their
--     purchase time is not known, so they are not backfilled).
--   · wallet_purchases_welcome_phone_once_idx: one live Welcome (not expired,
--     not failed: the definition wallet_purchases_welcome_once_idx has always
--     used) per place and phone hash.
--   · wallet_open_purchase: with p_lead.welcome_rules = true and a Welcome in
--     the basket, p_lead.welcome_phone_hash is checked inside the place's
--     advisory lock (a live Welcome here under the same hash, on any account,
--     answers welcome_used) and written on the Welcome row. A unique
--     violation of the new index, should one ever pass the check, also
--     answers welcome_used, never duplicate.
--
-- Without welcome_rules nothing reads or writes the column: the body is
-- 20270126091000's, line for line, for that caller.
--
-- Additive, idempotent and safe on live data: a nullable column with no
-- default (no table rewrite), a check that every existing row (NULL) passes,
-- a partial index that holds no row today, and create-or-replace of the
-- function with the same signature and grants.
--
-- Rollback: restore 20270126091000_one_open_purchase.sql's
-- wallet_open_purchase; drop wallet_purchases_welcome_phone_once_idx, the
-- check wallet_purchases_welcome_phone_hash_shape and the column.

alter table public.wallet_purchases
  add column if not exists welcome_phone_hash text;

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'wallet_purchases_welcome_phone_hash_shape'
                    and conrelid = 'public.wallet_purchases'::regclass) then
    alter table public.wallet_purchases
      add constraint wallet_purchases_welcome_phone_hash_shape
      check (welcome_phone_hash is null
             or (voucher = 'voucher_welcome' and welcome_phone_hash ~ '^[0-9a-f]{64}$'));
  end if;
end
$$;

comment on column public.wallet_purchases.welcome_phone_hash is
  'MESITA-5783: on a Welcome purchase opened under the Welcome rules, HMAC-SHA256 (64 hex) of the buyer''s verified E.164 phone at purchase, keyed by a server secret (_shared/wallet/vouchers.ts welcomePhoneHash). Never the number. NULL on other vouchers and on Welcome purchases from before MESITA-5783. One live Welcome per place and hash (wallet_purchases_welcome_phone_once_idx).';

-- One live Welcome per place and verified phone, whatever the account.
create unique index if not exists wallet_purchases_welcome_phone_once_idx
  on public.wallet_purchases (place_id, welcome_phone_hash)
  where voucher = 'voucher_welcome' and status not in ('expired', 'failed') and welcome_phone_hash is not null;

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_rules boolean := p_lead -> 'welcome_rules' = 'true'::jsonb;
  -- MESITA-5783: the buyer's phone hash, only under the Welcome rules.
  v_phone_hash text := case when p_lead -> 'welcome_rules' = 'true'::jsonb
                            then nullif(p_lead ->> 'welcome_phone_hash', '') end;
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_limit bigint;
  v_lead uuid;
  v_stage text := 'lead';
  v_constraint text;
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
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5746: Welcome is for a first time here. Only when the caller
  -- asks (the Welcome rules are on) and the basket holds a Welcome.
  if v_rules
     and exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'voucher' = 'voucher_welcome') then
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and place_id = v_place
                  and status not in ('expired', 'failed'))
       or exists (select 1 from public.pay_bills
                   where consumer_id = v_consumer and place_id = v_place and status = 'paid') then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
    -- MESITA-5783: and for a first time on this phone number here, on any
    -- account.
    if v_phone_hash is not null
       and exists (select 1 from public.wallet_purchases
                    where place_id = v_place and voucher = 'voucher_welcome'
                      and welcome_phone_hash = v_phone_hash
                      and status not in ('expired', 'failed')) then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.place_id = v_place
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open') or (o.status = 'needs_review' and o.paid_at is null)))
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
  if v_limit is null or v_outstanding + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes,
                                         welcome_phone_hash)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window,
            case when p_lead ->> 'voucher' = 'voucher_welcome' then v_phone_hash end)
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes,
                                           welcome_phone_hash)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window,
              case when r ->> 'voucher' = 'voucher_welcome' then v_phone_hash end);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. The phone's Welcome
    -- index (MESITA-5783) is welcome_used wherever it fires; otherwise, on
    -- the lead it is the request_id (or Welcome's once index): the caller
    -- resumes; on a follower, Welcome bought meanwhile.
    get stacked diagnostics v_constraint = constraint_name;
    return jsonb_build_object('ok', false, 'code',
      case when v_constraint = 'wallet_purchases_welcome_phone_once_idx' then 'welcome_used'
           when v_stage = 'lead' then 'duplicate'
           else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
revoke all on function public.wallet_open_purchase(jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.wallet_open_purchase(jsonb, jsonb, bigint) to service_role;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5134/5145/5409/5659/5746/5848/5783: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin and the lead''s pay_window_minutes, an integer 5 to 120 or NULL), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). With p_lead.welcome_rules = true and a Welcome in the basket, the guest must also be a first-timer at the place, checked inside the same lock: no purchase there that is not expired or failed, and no paid bill there; and (MESITA-5783) no live Welcome there under p_lead.welcome_phone_hash on any account; the hash is written on the Welcome row (wallet_purchases_welcome_phone_once_idx). MESITA-5848: one open purchase per guest, place, livemode and units (the lead and its followers as a multiset of vouchers): while one of the guest''s purchases with the same units has a row opening, open, or needs_review never paid, a new request_id is answered that purchase, { ok: false, code: duplicate, purchase_id, twin: true }, and nothing is written. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate (purchase_id and twin on an open twin) | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';
