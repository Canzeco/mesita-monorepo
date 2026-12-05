-- MESITA-5659 — the pay window saved in Admin › Offers is the time a guest has
-- to pay for a voucher (Genesis M, global configuration; B4 build task 2).
--
-- Before: app_config.money_config.guest_pay_window_minutes was stored and
-- editable and nothing read it. A voucher purchase's PaymentIntent lived ten
-- minutes (PURCHASE_PI_TTL_MS, a constant in _shared/wallet/purchase-pi.ts),
-- and wallet_place_outstanding counted a purchase still being paid for a
-- fixed 30 minutes from its creation.
--
-- After:
--   1. wallet_purchases.pay_window_minutes: the window the purchase opened
--      with, written once by wallet_open_purchase (the lead's value on the
--      lead and on every follower) and never moved, so a later save changes
--      only purchases opened after it. NULL on every row opened before this
--      migration (and by a function deployed before it): those keep the ten
--      minutes they started with.
--   2. wallet_place_outstanding's in-flight window FOLLOWS the row: a
--      purchase still being paid counts for its own pay window plus 20
--      minutes. The 20 minutes are the margin the fixed window already had
--      (30 = 10 + 20): the settle cron runs every 5 minutes and cancels the
--      PaymentIntent BEFORE it releases the row, so the row leaves `open`
--      well inside the margin. No saved value (5 to 120) can let the hold
--      lapse while the payment can still succeed.
--   3. The stored value: the key is absent in production, and absent reads 5
--      (GUEST_PAY_WINDOW_DEFAULT). Five would halve the window guests have
--      today, so the key is set to 10, today's window, wherever it is not
--      stored yet. A value an admin already saved is left alone.
--
-- Additive and idempotent: the column is nullable with no default (no table
-- rewrite), both functions are create-or-replace with the same signature and
-- grants, the config write only fills a missing key.
--
-- Rollback: restore 20261128230000's wallet_place_outstanding and
-- 20261202060000's wallet_open_purchase; the column can stay (nothing else
-- reads it) or `alter table public.wallet_purchases drop column
-- pay_window_minutes`; remove the key with
-- `update public.app_config set money_config = money_config - 'guest_pay_window_minutes' where id = 1`.

-- ━━━ 1. The window a purchase opened with ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.wallet_purchases
  add column if not exists pay_window_minutes smallint
    constraint wallet_purchases_pay_window_minutes_check check (pay_window_minutes between 5 and 120);

comment on column public.wallet_purchases.pay_window_minutes is
  'MESITA-5659: the minutes the guest has to pay, counted from created_at: money_config.guest_pay_window_minutes as it read when the purchase opened, written once by wallet_open_purchase and never moved. NULL = opened before the key was read: ten minutes.';

-- ━━━ 2. The capacity hold lasts as long as the row's own pay window ━━━━━━━━

create or replace function public.wallet_place_outstanding(p_place_id uuid, p_currency text, p_livemode boolean)
 returns integer
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select (
    coalesce((select sum(amount_cents) from public.wallet_entries
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode), 0)
    + coalesce((select sum(amount_cents) from public.wallet_gifts
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode
                 and status = 'open'), 0)
    -- MESITA-5134: credit still being paid (price and bonus), so two buys at
    -- once both count. MESITA-5659: for the row's own pay window (NULL = the
    -- ten minutes of a row opened before the key was read) plus 20 minutes,
    -- the settle cron's margin; a row older than that is the settle cron's.
    + coalesce((select sum(amount_cents + coalesce(bonus_cents, 0)) from public.wallet_purchases
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode
                 and status in ('opening', 'open')
                 and created_at > now() - make_interval(mins => coalesce(pay_window_minutes, 10) + 20)), 0)
  )::integer;
$function$;
revoke all on function public.wallet_place_outstanding(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.wallet_place_outstanding(uuid, text, boolean) to service_role;
comment on function public.wallet_place_outstanding(uuid, text, boolean) is
  'MESITA-3947/5134/5659: the credit a place owes in one currency and universe: every ledger entry, open gifts, and the price and bonus of its wallet_purchases still being paid (opening or open, younger than their own pay window, pay_window_minutes or ten, plus 20 minutes). Read by the voucher buy (with wallet_open_purchase), the settlement re-check and Business › Offers. Service role only.';

-- ━━━ 3. The buy writes the window on its rows ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 20261202060000's body, plus pay_window_minutes: the lead's value, on the
-- lead and on every follower (one PaymentIntent, one clock). A value that is
-- not an integer 5 to 120 is stored as NULL (ten minutes), never an error: a
-- bad window must not stop a sale.

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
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
  'MESITA-5134/5145/5409/5659: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin and the lead''s pay_window_minutes, an integer 5 to 120 or NULL), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';

-- ━━━ 4. The stored window is today's ten minutes until an admin saves another ━

update public.app_config
   set money_config = jsonb_set(coalesce(money_config, '{}'::jsonb), '{guest_pay_window_minutes}', '10'::jsonb)
 where id = 1
   and (money_config is null or jsonb_typeof(money_config) = 'object')
   and not (coalesce(money_config, '{}'::jsonb) ? 'guest_pay_window_minutes');
