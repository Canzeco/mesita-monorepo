-- MESITA-8206: Referrals (removed 2026-12-30, MESITA-8157, never used) leaves
-- the live functions, and its own functions go.
--
-- 1. The nightly money check loses its two checks of referrers. They found
--    nothing: production holds no code, no commission and no referral payout.
-- 2. place_create_open loses its three code parameters. Edge Functions send
--    arguments by name and none sends these.
-- 3. The seven functions only Referrals used are dropped.
--
-- The tables, the code columns and payout_open's referral side wait for the
-- next migrations. Rollback: a follow-up migration that creates them again
-- from 20270202300000_referral_payouts.sql, 20270211232600_sql_hygiene_batch.sql
-- and 20270206040000_place_creation_payments_plan_mode_drop.sql.

-- ── 1. The nightly money check ─────────────────────────────────────────────
create or replace function public.wallet_reconcile_run()
 returns table(run_check text, run_ok boolean, run_found integer, run_error text)
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_check text;
  v_found integer;
  v_now timestamptz := now();
begin
  foreach v_check in array array[
    'negative_balance', 'purchase_credit_sum',
    'duplicate_intent', 'refund_over_charge',
    'stripe_event_unfinished',
    'credit_on_unpaid_purchase'
  ] loop
    begin
      with hits as (
        select 'ledger'::text as kind, md5(coalesce(e.consumer_id::text, 'deleted') || e.commerce_account_id::text || e.currency || e.livemode::text)::uuid as sid,
               jsonb_build_object('consumer_id', e.consumer_id, 'place_id', e.place_id,
                                  'commerce_account_id', e.commerce_account_id, 'currency', e.currency,
                                  'livemode', e.livemode, 'balance_cents', sum(e.amount_cents)) as detail
          from public.wallet_entries e
         where v_check = 'negative_balance'
         -- MESITA-7123: per Merchant account, so one's credit never hides another's debt.
         group by e.consumer_id, e.place_id, e.commerce_account_id, e.currency, e.livemode
        having sum(e.amount_cents) < 0
        union all
        select 'purchase', p.id, jsonb_build_object('expected_cents', p.amount_cents + coalesce(p.bonus_cents, 0),
                                                    'credited_cents', coalesce(c.credited, 0), 'status', p.status)
          from public.wallet_purchases p
          left join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus')
          ) c on true
         where v_check = 'purchase_credit_sum'
           and p.status in ('paid', 'partly_refunded', 'refunded', 'needs_review')
           and p.paid_at is not null
           -- MESITA-6205: a refund of a purchase that never had credit
           -- (given up, then refunded) is complete with none.
           and not (coalesce(c.credited, 0) = 0 and p.refunded_cents > 0)
           and coalesce(c.credited, 0) <> p.amount_cents + coalesce(p.bonus_cents, 0)
        union all
        select 'intent', md5(d.pi)::uuid, jsonb_build_object('payment_intent', d.pi, 'rows', d.n, 'table', d.tbl)
          from (
            select stripe_payment_intent_id as pi, count(distinct coalesce(basket_lead_id, id)) as n, 'wallet_purchases' as tbl
              from public.wallet_purchases where stripe_payment_intent_id is not null
             group by stripe_payment_intent_id
            union all
            -- MESITA-6205: the same intent on a voucher purchase and on a
            -- payment (each table keeps its own intent unique).
            select p.stripe_payment_intent_id, 2, 'wallet_purchases+wallet_payments'
              from public.wallet_purchases p
             where p.stripe_payment_intent_id is not null
               and exists (select 1 from public.wallet_payments w
                            where w.stripe_payment_intent_id = p.stripe_payment_intent_id)
             group by p.stripe_payment_intent_id
          ) d
         where v_check = 'duplicate_intent' and d.n > 1
        union all
        select 'payment', w.id, jsonb_build_object('refunded_cents', w.refunded_cents, 'charged_cents', w.card_cents + w.tip_cents)
          from public.wallet_payments w
         where v_check = 'refund_over_charge' and coalesce(w.refunded_cents, 0) > w.card_cents + w.tip_cents
        union all
        select 'stripe_event', md5('stripe_platform_events:' || s.id)::uuid,
               jsonb_build_object('table', 'stripe_platform_events', 'event_id', s.id, 'type', s.type,
                                  'received_at', s.received_at, 'last_error', s.last_error)
          from public.stripe_platform_events s
         where v_check = 'stripe_event_unfinished'
           and s.processed_at is null and s.received_at < v_now - interval '1 day'
        union all
        select 'stripe_event', md5('stripe_connect_events:' || c.id)::uuid,
               jsonb_build_object('table', 'stripe_connect_events', 'event_id', c.id, 'type', c.type,
                                  'account', c.account, 'received_at', c.received_at)
          from public.stripe_connect_events c
         where v_check = 'stripe_event_unfinished'
           and c.processed_at is null and c.received_at < v_now - interval '1 day'
        union all
        -- MESITA-6205: credit on the ledger of a purchase that was never paid.
        select 'purchase', p.id, jsonb_build_object('credited_cents', c.credited, 'status', p.status)
          from public.wallet_purchases p
          join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus') and e.amount_cents > 0
          ) c on c.credited > 0
         where v_check = 'credit_on_unpaid_purchase'
           and (p.paid_at is null or p.status in ('opening', 'open', 'failed', 'expired'))
      ), up as (
        insert into public.wallet_reconcile_findings (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
        select v_check, h.kind, h.sid, h.detail, v_now, v_now from hits h
        on conflict (check_key, subject_kind, subject_id)
          do update set detail = excluded.detail, last_seen_at = excluded.last_seen_at
        returning 1
      )
      select count(*) into v_found from up;

      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found) values (v_check, v_now, true, v_found);
      run_check := v_check; run_ok := true; run_found := v_found; run_error := null;
      return next;
    exception when others then
      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found, error) values (v_check, v_now, false, 0, sqlerrm);
      run_check := v_check; run_ok := false; run_found := 0; run_error := sqlerrm;
      return next;
    end;
  end loop;
end;
$function$;

create or replace function internal.wallet_reconcile_findings_livemode()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.livemode is null then
    if new.subject_kind = 'purchase' then
      select p.livemode into new.livemode from public.wallet_purchases p where p.id = new.subject_id;
    elsif new.subject_kind = 'payment' then
      select w.livemode into new.livemode from public.wallet_payments w where w.id = new.subject_id;
    end if;
  end if;
  return new;
end;
$$;

-- Their last run rows, so the Money issues card does not list checks that
-- no longer run.
delete from public.wallet_reconcile_runs where check_key in ('partner_debt_other_currency', 'partner_commission_held', 'partner_take_back_stuck');

-- ── 2. Opening an Add a place payment ──────────────────────────────────────
drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, boolean);

create function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3,
  p_plan_tier smallint default 0,
  p_place_amount_cents integer default null,
  p_plan_amount_cents integer default 0,
  p_anonymous boolean default false
)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_row public.place_creation_payments;
  v_tier smallint := coalesce(p_plan_tier, 0);
  v_plan_cents integer := coalesce(p_plan_amount_cents, 0);
  v_place_cents integer := p_place_amount_cents;
begin
  -- MESITA-6630: only the anonymous door marks a row, and it never names a guest.
  if coalesce(p_anonymous, false) and p_consumer_id is not null then
    raise exception 'place_create_open: an anonymous row names no guest' using errcode = '22023';
  end if;

  if v_place_cents is null and v_tier = 0 and v_plan_cents = 0 then
    v_place_cents := p_amount_cents;
  end if;

  -- MESITA-6205: two checkouts of one guest opened at once both counted the
  -- open ones before either inserted; the guest's lock makes the count and the
  -- insert one step.
  perform pg_advisory_xact_lock(hashtext('place_create_open:' || p_consumer_id::text));

  insert into public.place_creation_payments
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents, anonymous)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         coalesce(p_anonymous, false)
   where (select count(*) from public.place_creation_payments
           where consumer_id = p_consumer_id and status = 'open') < p_max_open
  on conflict (consumer_id, google_place_id) where status = 'open' do nothing
  returning * into v_row;
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'inserted', 'row', to_jsonb(v_row));
  end if;

  select * into v_row from public.place_creation_payments
   where consumer_id = p_consumer_id and google_place_id = p_google_place_id and status = 'open';
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'reused', 'row', to_jsonb(v_row));
  end if;
  return jsonb_build_object('outcome', 'too_many');
end;
$function$;

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, boolean) is
  'MESITA-5180/5681/6630/7339: opens a place_creation_payments row (≤ p_max_open open per guest, one open per guest and place) or returns the open one; p_anonymous marks a row the anonymous Add a place opened (no guest).';
revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, boolean) to service_role;

-- ── 3. Referrals' own functions, callers first ─────────────────────────────
drop function if exists public.partner_codes_roll();
drop function if exists public.partner_code_renews(text);
drop function if exists public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid);
drop function if exists public.referral_ledger(boolean, uuid);
drop function if exists public.partner_commission_standing(boolean, uuid);
drop function if exists public.partner_commissions_to_step(boolean, integer);
drop function if exists public.partner_commissions_missing(boolean, timestamptz, integer);
