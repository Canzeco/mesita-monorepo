-- MESITA-8202: the seven tables of Rewards are deleted for good, with what only
-- they used. Approved by Pato on 2026-12-30 ("Delete all 11": these and the four
-- of Referrals, which went with 20270212010600). It cannot be undone.
--
-- Production, read 2026-12-30: all seven empty, and no object in the storage
-- bucket reward-cards, which stays (docs/operations/gone.md). Foreign keys into
-- them come only from them; no view, policy or cron job names one. No live
-- function reads them since MESITA-8196.
--
-- Retired Edge Functions the cleanup has not deleted yet do read the tables and
-- answer an error from here until it does. Only an old phone build calls one.
--
-- Locks: ACCESS EXCLUSIVE on the seven, on consumers (it loses a trigger) and on
-- places. All are taken together or not at all, tried again every quarter of a
-- second, 80 times, so nothing queues behind this while it waits. If it never
-- gets them, it fails whole and is run again.
--
-- Rollback: none for the data. The shapes are in the migrations that made them.

begin;

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ━━━ 1. Count again; a row anywhere stops it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $locks$
begin
  for v_try in 1..80 loop
    begin
      lock table public.place_rewards, public.place_notices, public.place_visits, public.reward_card_pictures,
        public.reward_events, public.reward_memberships, public.reward_pass_devices,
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
    'reward_memberships', 'reward_pass_devices'
  ] loop
    execute format('select count(*) from public.%I', v_table) into v_rows;
    if v_rows > 0 then v_found := v_found || format('%s holds %s rows', v_table, v_rows); end if;
  end loop;
  if cardinality(v_found) > 0 then
    raise exception 'MESITA-8202: nothing was deleted: %', array_to_string(v_found, '; ');
  end if;
end;
$gate$;

-- ━━━ 2. The Activity list, without the visits card ━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 20270211234800's body, less the card and p_rewards, which no caller sends.

drop function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb, boolean);
create function public.place_monitor_list(
  p_place_id uuid, p_livemode boolean, p_kind text, p_customer text default null, p_id uuid default null, p_before jsonb default null)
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
                                          where e.bill_id = t.id and e.kind = 'cashback'), 0)) as payload,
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
             'not_mine', pb.not_mine),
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

revoke all on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb) to service_role;

-- ━━━ 3. The database functions nothing calls ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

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

-- ━━━ 4. Limits and flags only they used ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

delete from public.app_limits where key = 'place_notices_per_place_week';
delete from public.app_limits where key = 'reward_scans_per_card_hour';
delete from public.app_limits where key = 'reward_gives_per_card_hour';

update public.app_config
   set feature_flags = feature_flags - 'place_notices' - 'place_web_pay'
 where feature_flags ?| array['place_notices', 'place_web_pay'];

-- ━━━ 5. The trigger and the seven tables ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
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

commit;
