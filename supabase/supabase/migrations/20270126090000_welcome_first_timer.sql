-- MESITA-5746 — a Welcome voucher is for a guest's first time at the place
-- (Genesis C1, point 8; Pato, 2026-12-04).
--
-- Before: the only database rule was wallet_purchases_welcome_once_idx, one
-- live Welcome purchase per guest per place. A guest who had bought Small
-- there, or paid a bill there, could still buy Welcome (MESITA-3854,
-- MESITA-5336).
--
-- After: when the caller asks (p_lead.welcome_rules = true, sent by
-- _shared/wallet/vouchers.ts openPurchaseRow while the feature flag
-- `welcome_rules` is on), wallet_open_purchase repeats the first-timer check
-- for a basket that holds a Welcome, INSIDE the place's advisory lock:
--   · the guest has no purchase at the place, of any voucher, that is paid
--     or still being paid (status not expired or failed: the definition the
--     Welcome index has always used), and
--   · the guest has no paid bill at the place (pay_bills.status = 'paid').
-- Otherwise it answers { ok: false, code: 'welcome_used' } and writes
-- nothing. A gift received is neither a purchase nor a bill, so it never
-- counts. The Edge Function reads the same two facts for the offer; this is
-- the copy that cannot race: every buy at the place waits on the lock, so of
-- two buys started together the second sees the first one's rows.
--
-- A retry of the same request (the guest's request_id already has a row) is
-- answered `duplicate` first, as before, so the caller resumes its own
-- purchase instead of reading welcome_used.
--
-- The three account requirements (verified phone, Instagram handle, profile
-- photo) stay in the Edge Function: they are facts of the guest's own
-- account, read in the same request that opens the row, and no second buy
-- can change them, so there is nothing for the lock to order.
--
-- Without the key (the flag off, or a function deployed before this
-- migration) the body is 20261225090000's, line for line.
--
-- Additive and idempotent: create-or-replace with the same signature and
-- grants; no table, column, index or row changes.
--
-- Rollback: restore 20261225090000's wallet_open_purchase.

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
  v_credit bigint;
  v_outstanding bigint;
  v_limit bigint;
  v_lead uuid;
  v_stage text := 'lead';
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the check and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- MESITA-5746: Welcome is for a first time here. Only when the caller
  -- asks (the Welcome rules are on) and the basket holds a Welcome.
  if p_lead -> 'welcome_rules' = 'true'::jsonb
     and exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'voucher' = 'voucher_welcome') then
    -- The same request again: the caller resumes its own row.
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
      return jsonb_build_object('ok', false, 'code', 'duplicate');
    end if;
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and place_id = v_place
                  and status not in ('expired', 'failed'))
       or exists (select 1 from public.pay_bills
                   where consumer_id = v_consumer and place_id = v_place and status = 'paid') then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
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
                                         request_id, pay_source, pay_with, origin, pay_window_minutes)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window)
    returning id into v_lead;
    v_stage := 'follower';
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
  'MESITA-5134/5145/5409/5659/5746: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin and the lead''s pay_window_minutes, an integer 5 to 120 or NULL), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). With p_lead.welcome_rules = true and a Welcome in the basket, the guest must also be a first-timer at the place, checked inside the same lock: no purchase there that is not expired or failed, and no paid bill there. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';
