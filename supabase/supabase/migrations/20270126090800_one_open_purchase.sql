-- MESITA-5848 — a guest cannot open a second purchase of the same voucher at
-- the same place while an earlier one is still open or under review
-- (Genesis B, Buy Credits; follow-up of MESITA-5645).
--
-- Before: wallet_open_purchase told a second purchase from the first only by
-- its request_id (answer `duplicate`), plus Welcome's once-per-guest index.
-- Both clients keep that id in memory, so a page reload or an app restart
-- sent a new one and opened a second purchase of the same voucher while the
-- first was still being paid or under review: one intent, two charges.
--
-- After: inside the place's advisory lock, before the Credits Limit and the
-- insert, the function looks for the guest's OPEN TWIN: a purchase by the
-- same guest at the same place, in the same livemode, whose units (the lead
-- and its basket followers, as a multiset of voucher keys) are this buy's
-- units, and of which any row is still open:
--   · status opening or open (being paid), or
--   · status needs_review with paid_at null (the settle gave up: under
--     review, never paid).
-- When there is one, it answers { ok: false, code: 'duplicate',
-- purchase_id: <the twin's lead>, twin: true } and writes nothing. The
-- caller (_shared/wallet/vouchers.ts openPurchaseRow, voucher-card.ts
-- openVoucherCard) resumes that purchase exactly as it resumes its own
-- request_id: no second row, no second PaymentIntent. An Edge Function from
-- before this migration reads it as a `duplicate` whose request_id has no
-- row and answers 409 in_progress: it opens nothing either.
--
-- Closed purchases never count (paid, refunded, partly refunded, failed,
-- expired, or needs_review with paid_at set): the guest can still buy the
-- same voucher twice on purpose. Another voucher, another basket, another
-- place or another guest is never a twin.
--
-- Order inside the lock: the same request_id again (`duplicate`, no
-- purchase_id: the caller reads its own row), then the Welcome rules
-- (MESITA-5746, unchanged: an open Welcome is `welcome_used` under them),
-- then the twin, then the Credits Limit, then the rows. Every buy at the
-- place waits on the lock, so of two taps started together the second sees
-- the first one's rows and is answered its twin.
--
-- Additive and idempotent: create-or-replace with the same signature and
-- grants; no table, column, index or row changes. Purchases already open are
-- untouched; they only become twins a new tap resumes.
--
-- Rollback: restore 20270126090000_welcome_first_timer.sql's
-- wallet_open_purchase.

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
  v_units text[];
  v_twin uuid;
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
  if p_lead -> 'welcome_rules' = 'true'::jsonb
     and exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'voucher' = 'voucher_welcome') then
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and place_id = v_place
                  and status not in ('expired', 'failed'))
       or exists (select 1 from public.pay_bills
                   where consumer_id = v_consumer and place_id = v_place and status = 'paid') then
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
  'MESITA-5134/5145/5409/5659/5746/5848: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin and the lead''s pay_window_minutes, an integer 5 to 120 or NULL), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). With p_lead.welcome_rules = true and a Welcome in the basket, the guest must also be a first-timer at the place, checked inside the same lock: no purchase there that is not expired or failed, and no paid bill there. MESITA-5848: one open purchase per guest, place, livemode and units (the lead and its followers as a multiset of vouchers): while one of the guest''s purchases with the same units has a row opening, open, or needs_review never paid, a new request_id is answered that purchase, { ok: false, code: duplicate, purchase_id, twin: true }, and nothing is written. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate (purchase_id and twin on an open twin) | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';
