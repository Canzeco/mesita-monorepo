-- MESITA-8202: the eleven tables of Rewards and Referrals are deleted for good.
-- Approved by Pato on 2026-12-30 ("Delete all 11"). It cannot be undone.
--
--   Rewards     place_rewards, place_notices, place_visits, reward_card_pictures,
--               reward_events, reward_memberships, reward_pass_devices
--   Referrals   partners, partner_codes, partner_commissions, place_partner_codes
--
-- Production, read 2026-12-30: ten tables empty, one row in partners (one
-- account's empty record: no code, no commission). That row is not copied.
-- Foreign keys into the eleven come only from the eleven; no view, policy or
-- cron job names one.
--
-- With them go what only they used: their 23 database functions, the trigger
-- that deleted a closing guest's cards, four rows of app_limits, three keys
-- of app_config.feature_flags, six columns of the two purchase tables
-- (partner_code, list_amount_cents, discount_cents) and two of payout_config
-- (referral_min_usd_cents, referral_wait_days). All eight columns are counted
-- first too: a value in one stops everything, and nothing is deleted.
--
-- STAYS: payees, payouts and payout_config with its two accounts (Refunds),
-- place_invites, everything of the Wallet, and the storage bucket reward-cards
-- (the card colour's renderer is a file in it).
--
-- Order: it runs after the deploy of MESITA-8196, whose main names none of the
-- tables. The functions deployed then work before and after it: none sends
-- place_create_open's three dropped arguments, and place_monitor_list keeps
-- its signature and its answers.
--
-- Retired functions the cleanup has not deleted yet (15 of Rewards, 9 of
-- Referrals) do read the tables, and answer an error from here until it does.
-- Only an old phone build can still call one.
--
-- Locks: ACCESS EXCLUSIVE on the eleven, and on the six tables that stay and
-- lose a column or a trigger (section 1). All seventeen are taken together or
-- not at all, and never waited for: a busy one frees the rest, and it tries
-- again every quarter of a second, 80 times. So nothing queues behind it while
-- it waits. Held, there are catalog changes only, no rewrite. If it never gets
-- them, it fails whole and is run again.
--
-- Rollback: none for the data. The shapes and bodies are in the migrations
-- 20270122090000 to 20270212006000 that name them.

begin;

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ━━━ 1. Count again; anything unexpected stops it ━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $locks$
begin
  for v_try in 1..80 loop
    begin
      lock table public.place_rewards, public.place_notices, public.place_visits, public.reward_card_pictures,
        public.reward_events, public.reward_memberships, public.reward_pass_devices,
        public.partners, public.partner_codes, public.partner_commissions, public.place_partner_codes,
        public.payout_config, public.payouts, public.premier_refill_purchases, public.place_creation_payments,
        public.consumers, public.places
        in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      -- Leaving the block has freed what it had taken.
      if v_try = 80 then raise; end if;
    end;
    perform pg_sleep(0.25);
  end loop;
end;
$locks$;

do $gate$
declare
  v_table text;
  v_rows bigint;
  v_found text[] := '{}';
begin
  foreach v_table in array array[
    'place_rewards', 'place_notices', 'place_visits', 'reward_card_pictures', 'reward_events',
    'reward_memberships', 'reward_pass_devices', 'partner_codes', 'partner_commissions', 'place_partner_codes'
  ] loop
    execute format('select count(*) from public.%I', v_table) into v_rows;
    if v_rows > 0 then v_found := v_found || format('%s holds %s rows', v_table, v_rows); end if;
  end loop;

  -- The one known row, and no other.
  select count(*) into v_rows from public.partners;
  if v_rows > 1 or exists (select 1 from public.partners where created_at >= timestamptz '2026-12-30 00:00:00+00') then
    v_found := v_found || format('partners holds %s rows, or a new one', v_rows);
  end if;

  select count(*) into v_rows from public.payouts where kind = 'referral';
  if v_rows > 0 then v_found := v_found || format('payouts holds %s referral payouts', v_rows); end if;

  -- The columns that go with them.
  select count(*) into v_rows from public.place_creation_payments
   where partner_code is not null or list_amount_cents is not null or discount_cents <> 0;
  if v_rows > 0 then v_found := v_found || format('place_creation_payments holds %s purchases with a code', v_rows); end if;
  select count(*) into v_rows from public.premier_refill_purchases
   where partner_code is not null or list_amount_cents is not null or discount_cents <> 0;
  if v_rows > 0 then v_found := v_found || format('premier_refill_purchases holds %s purchases with a code', v_rows); end if;
  select count(*) into v_rows from public.payout_config
   where referral_min_usd_cents is not null or referral_wait_days is not null;
  if v_rows > 0 then v_found := v_found || format('payout_config holds a Referrals setting in %s rows', v_rows); end if;

  if cardinality(v_found) > 0 then
    raise exception 'MESITA-8202: nothing was deleted: %', array_to_string(v_found, '; ');
  end if;
end;
$gate$;

-- ━━━ 2. The nightly money check, without the two Referrals checks ━━━━━━━━━━━
-- 20270202300000's body, less those two.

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
         -- MESITA-7123: per Commerce account, so one's credit never hides another's debt.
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

comment on function public.wallet_reconcile_run() is
  'MESITA-5413: runs the nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by cron-wallet-reconcile. MESITA-5874: stripe_event_unfinished. MESITA-6205: credit_on_unpaid_purchase; the credit sum covers needs_review; duplicate_intent across purchases and payments; refund_over_charge on card + tip. MESITA-8202: the Referrals checks are gone.';

-- ━━━ 3. The Activity list, without the visits card ━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 20270211234800's body, less the card. The signature stays: p_rewards true
-- answers `reward: null` on each visit, as it does over the empty tables today.

create or replace function public.place_monitor_list(
  p_place_id uuid, p_livemode boolean, p_kind text, p_customer text default null, p_id uuid default null, p_before jsonb default null,
  p_rewards boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_rank integer := coalesce((p_before ->> 'rank')::integer, 0);
  v_at timestamptz := (p_before ->> 'at')::timestamptz;
  v_id uuid := (p_before ->> 'id')::uuid;
  v_rows jsonb;
  v_next jsonb;
begin
  if p_kind not in ('visits', 'vouchers', 'gifts', 'payments', 'credits') then
    raise exception 'place_monitor_list: kind must be visits, vouchers, gifts, payments or credits';
  end if;

  with paid as (
    select t.* from public.place_visit_rows(p_place_id, p_livemode) t where p_kind = 'visits'
  ), base as (
    -- Visits: the paid bills place_visit_rows keeps (MESITA-4682), with how
    -- each was settled. MESITA-5456: no bill is split; 'split', 'shares' and
    -- 'shares_total_cents' stay constant for the Business app.
    select t.id, t.at, 0 as rank,
           t.consumer_id, null::uuid as other_id,
           jsonb_build_object(
             'status', t.status,
             'ticket_status', t.ticket_status,
             'cancel_reason', null,
             'cancel_note', null,
             'bill_cents', t.bill_cents,
             'tip_cents', t.tip_cents,
             'card_cents', t.card_bill_cents,
             'credit_cents', t.credit_cents,
             'outside_cents', t.cash_bill_cents,
             'split', false,
             'shares', 0,
             'shares_total_cents', 0,
             'ticket', t.ticket,
             -- MESITA-4703: the cashback this bill earned (MESITA-4698), 0 when none.
             'cashback_cents', coalesce((select sum(e.amount_cents) from public.wallet_entries e
                                          where e.bill_id = t.id and e.kind = 'cashback'), 0))
           || case when p_rewards then jsonb_build_object('reward', null) else '{}'::jsonb end as payload,
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'payment', 'id', p.id) order by p.created_at)
                       from public.wallet_payments p
                      where p.bill_id = t.id and p.paid_at is not null), '[]'::jsonb) as links
      from paid t
    union all
    -- MESITA-5275: a checkout that ended Not paid, with why: who ended it
    -- (ended_by guest · waiter · timer), the side that went silent (left_by),
    -- or the guest's "not my bill". Nothing was paid, so no links.
    select pb.id, pb.updated_at, 0, pb.consumer_id, null::uuid,
           jsonb_build_object(
             'status', 'not_paid',
             'ticket_status', public.ticket_visit_status(st.state),
             'cancel_reason', public.ticket_visit_cancel_reason(st.state, pb.ended_by, pb.left_by, pb.not_mine, pb.cancel_reason),
             -- MESITA-5799: the waiter's note on the cancel.
             'cancel_note', pb.cancel_note,
             'bill_cents', pb.bill_cents,
             'tip_cents', pb.tip_cents,
             'ended_by', pb.ended_by,
             'left_by', pb.left_by,
             'not_mine', pb.not_mine)
           || case when p_rewards then jsonb_build_object('reward', null) else '{}'::jsonb end,
           '[]'::jsonb
      from public.pay_bills pb
           -- The bill's state as billState() reads it (_shared/bills/pay-bill.ts,
           -- MESITA-5543) for the rows this branch lists: a bill somebody ended
           -- is over whatever step its status column still holds.
           cross join lateral (
             select case
                      when pb.status = 'paid' then 'paid'
                      when pb.status = 'accepted' and pb.charging_at is not null then 'accepted'
                      when pb.ended_by = 'timer' or pb.status = 'expired' then 'expired'
                      else 'cancelled'
                    end as state) st
     where p_kind = 'visits'
       and pb.place_id = p_place_id and pb.livemode = p_livemode
       and (pb.ended_by is not null or pb.left_by is not null or pb.not_mine
            or pb.status in ('cancelled', 'expired'))
    union all
    -- Vouchers: paid prepayments.
    select v.id, v.paid_at, 0, v.consumer_id, null::uuid,
           jsonb_build_object(
             'status', v.status,
             -- Paid, bonus pending until the purchase's bonus entry lands.
             'ticket_status', public.ticket_voucher_status(
               v.status, v.dispute_status, v.paid_at,
               (select max(e.available_at) from public.wallet_entries e
                 where e.purchase_id = v.id and e.kind = 'bonus'),
               now()),
             'voucher', v.voucher,
             'amount_cents', v.amount_cents,
             'bonus_cents', v.bonus_cents,
             'refunded_cents', v.refunded_cents,
             'currency', v.currency),
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'credit', 'id', e.id) order by e.created_at)
                       from public.wallet_entries e where e.purchase_id = v.id), '[]'::jsonb)
      from public.wallet_purchases v
     where p_kind = 'vouchers'
       and v.place_id = p_place_id and v.livemode = p_livemode and v.paid_at is not null
    union all
    -- Payments (MESITA-4682, Pato: "just mention the Stripe Payments
    -- events"): card charges only. Cash and credit live on Visits.
    select p.id, p.paid_at, 0, p.consumer_id, null::uuid,
           jsonb_build_object(
             'status', p.status,
             'amount_cents', p.amount_cents,
             'credit_cents', p.credit_cents,
             'card_cents', p.card_cents,
             'outside_cents', p.outside_cents,
             'tip_cents', p.tip_cents,
             'refunded_cents', p.refunded_cents,
             'credit_refunded_cents', p.credit_refunded_cents,
             'currency', p.currency),
           (case when p.bill_id is not null then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', p.bill_id)) else '[]'::jsonb end)
           || coalesce((select jsonb_agg(jsonb_build_object('kind', 'credit', 'id', e.id) order by e.created_at)
                          from public.wallet_entries e where e.payment_id = p.id), '[]'::jsonb)
      from public.wallet_payments p
     where p_kind = 'payments'
       and p.place_id = p_place_id and p.livemode = p_livemode and p.paid_at is not null
       and p.card_cents > 0
    union all
    -- Credits: every wallet_entries row, the ledger itself.
    select e.id, e.created_at, 0, e.consumer_id,
           case e.kind when 'gift_out' then g.recipient_id
                       when 'gift_in' then g.sender_id
                       when 'gift_back' then g.recipient_id end,
           jsonb_build_object(
             'kind', e.kind,
             'reason', e.reason,
             'amount_cents', e.amount_cents,
             'currency', e.currency,
             'gift_status', g.status,
             'voucher', pu.voucher),
           (case when e.purchase_id is not null then jsonb_build_array(jsonb_build_object('kind', 'voucher', 'id', e.purchase_id)) else '[]'::jsonb end)
           || (case when e.payment_id is not null then jsonb_build_array(jsonb_build_object('kind', 'payment', 'id', e.payment_id)) else '[]'::jsonb end)
           || (case when coalesce(pay.bill_id, e.bill_id) is not null
                    then jsonb_build_array(jsonb_build_object('kind', 'visit', 'id', coalesce(pay.bill_id, e.bill_id))) else '[]'::jsonb end)
      from public.wallet_entries e
      left join public.wallet_gifts g on g.id = e.gift_id
      left join public.wallet_purchases pu on pu.id = e.purchase_id
      left join public.wallet_payments pay on pay.id = e.payment_id
     where p_kind = 'credits'
       and e.place_id = p_place_id and e.livemode = p_livemode
    union all
    -- Gifts (MESITA-4555): one row per gift link at the place: the sender is
    -- the row's guest, the friend who took it the other guest.
    select g.id, g.created_at, 0, g.sender_id, g.recipient_id,
           jsonb_build_object(
             'status', g.status,
             'ticket_status', public.ticket_gift_status(g.status),
             'amount_cents', g.amount_cents,
             'currency', g.currency,
             'claimed_at', g.claimed_at,
             'taken_back_at', g.taken_back_at),
           '[]'::jsonb
      from public.wallet_gifts g
     where p_kind = 'gifts'
       and g.place_id = p_place_id and g.livemode = p_livemode
  ), filtered as (
    select b.*
      from base b
     where (p_id is null or b.id = p_id
            or b.links @> jsonb_build_array(jsonb_build_object('id', p_id::text)))
       and (p_customer is null
            or public.place_customer_key(p_place_id, b.consumer_id) = p_customer
            or public.place_customer_key(p_place_id, b.other_id) = p_customer)
  ), page as (
    select f.*
      from filtered f
     where p_before is null
        or f.rank > v_rank
        or (f.rank = v_rank and (f.at, f.id) < (v_at, v_id))
     order by f.rank, f.at desc, f.id desc
     limit 51
  ), named as (
    select page.*,
           row_number() over (order by page.rank, page.at desc, page.id desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email,
           coalesce(nullif(btrim(oc.full_name), ''), nullif(btrim(oc.first_name), '')) as other_name,
           ou.email as other_email
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
      left join public.consumers oc on oc.id = page.other_id
      left join auth.users ou on ou.id = page.other_id
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id,
      'at', n.at,
      'rank', n.rank,
      'customer', public.place_customer_key(p_place_id, n.consumer_id),
      'other_customer', public.place_customer_key(p_place_id, n.other_id),
      'guest_name', n.guest_name,
      'guest_email', n.guest_email,
      'other_name', n.other_name,
      'other_email', n.other_email,
      'face', public.place_guest_face(n.consumer_id),
      'other_face', public.place_guest_face(n.other_id),
      'payload', n.payload,
      'links', n.links
    ) order by n.n) filter (where n.n <= 50), '[]'::jsonb),
    (select jsonb_build_object('rank', x.rank, 'at', x.at, 'id', x.id)
       from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_rows, v_next
    from named n;

  return jsonb_build_object('rows', v_rows, 'next', v_next);
end $$;

revoke all on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb, boolean) to service_role;

-- ━━━ 4. Opening a paid Add a place, without a code or its discount ━━━━━━━━━━━
-- 20270206040000's body, less the three arguments and the columns they filled.

drop function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, boolean);
create or replace function public.place_create_open(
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
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents,
     anonymous)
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
  'MESITA-5180/5681/5752/6630/7339: opens a place_creation_payments row (≤ p_max_open open per guest, one open per guest and place) or returns the open one; p_anonymous marks a row the anonymous Add a place opened (no guest).';

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, boolean) to service_role;

-- ━━━ 5. The database functions nothing calls ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

drop function public.reward_settings_save(uuid, integer, boolean, text, boolean, uuid, timestamptz);
drop function public.reward_place_open(uuid);
drop function public.reward_place_stats(uuid);
drop function public.reward_join(uuid, uuid);
drop function public.reward_leave(uuid, uuid);
drop function public.reward_visit(uuid, uuid, uuid);
drop function public.reward_redeem(uuid, uuid, integer, uuid);
drop function public.reward_story(uuid, text, integer);
drop function public.reward_local_day(uuid);
drop function public.place_visit_touch(uuid, uuid, date);
drop function public.reward_card_picture_claim(text);
drop function public.reward_card_picture_done(text, text, text);
drop function public.reward_pass_device_register(text, uuid, text);
drop function public.reward_pass_device_unregister(text, uuid);
drop function public.place_notice_send(uuid, uuid, uuid, text);

drop function public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid);
drop function public.referral_ledger(boolean, uuid);
drop function public.partner_commission_standing(boolean, uuid);
drop function public.partner_commissions_to_step(boolean, integer);
drop function public.partner_commissions_missing(boolean, timestamptz, integer);
drop function public.partner_codes_roll();
drop function public.partner_code_renews(text);

-- ━━━ 6. Limits, keys and columns only they used ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

delete from public.app_limits where key = 'place_notices_per_place_week';
delete from public.app_limits where key = 'reward_scans_per_card_hour';
delete from public.app_limits where key = 'reward_gives_per_card_hour';
delete from public.app_limits where key = 'partner_code_checks_per_session';

update public.app_config
   set feature_flags = feature_flags - 'place_notices' - 'place_web_pay' - 'genesis_partners'
 where feature_flags ?| array['place_notices', 'place_web_pay', 'genesis_partners'];

drop index public.place_creation_payments_partner_code_idx;
alter table public.place_creation_payments drop constraint place_creation_payments_partner_code_check;
alter table public.place_creation_payments drop constraint place_creation_payments_discount_check;
alter table public.place_creation_payments drop column partner_code;
alter table public.place_creation_payments drop column list_amount_cents;
alter table public.place_creation_payments drop column discount_cents;

drop index public.premier_refill_purchases_partner_code_idx;
alter table public.premier_refill_purchases drop constraint premier_refill_purchases_partner_code_check;
alter table public.premier_refill_purchases drop constraint premier_refill_purchases_discount_check;
alter table public.premier_refill_purchases drop column partner_code;
alter table public.premier_refill_purchases drop column list_amount_cents;
alter table public.premier_refill_purchases drop column discount_cents;

alter table public.payout_config drop column referral_min_usd_cents;
alter table public.payout_config drop column referral_wait_days;

-- ━━━ 7. The trigger and the eleven tables ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Children first, by name, never with cascade: a dependant must stop this.

drop trigger consumers_close_drops_reward_rows on public.consumers;
drop function internal.consumer_close_drops_reward_rows();

drop table public.reward_pass_devices;
-- contract-drop-ok: unused only delete-history-free.ts names it, in KEPT, a list of foreign keys that no query reads
drop table public.reward_events;
-- contract-drop-ok: unused only delete-history-free.ts names it, in KEPT, a list of foreign keys that no query reads
drop table public.reward_memberships;
-- contract-drop-ok: unused only delete-history-free.ts names it, in KEPT, a list of foreign keys that no query reads
drop table public.place_visits;
drop table public.place_notices;
drop table public.place_rewards;
drop table public.reward_card_pictures;

drop table public.place_partner_codes;
drop table public.partner_commissions;
-- contract-drop-ok: unused place-create-checkout.ts answers a word of that name, partner_codes: false, to installed phone builds; it reads no table
drop table public.partner_codes;
-- contract-drop-ok: unused delete-history-free.ts names its key in KEPT, which no query reads; elsewhere the word is Admin's list of Mesita Partners
drop table public.partners;

commit;
