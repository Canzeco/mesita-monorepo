-- MESITA-8065: Business > Activity > Visits is one row a visit. A visit's card
-- part (the count its stamp reached, a story's second stamp, the card filled,
-- the reward given) sits on the first bill that guest paid at the place that
-- day, by the place's calendar, else on a row of its own. It is chosen before
-- the cursor, the filters and the search, so it never moves between pages.
--
-- This is the join of 20270211220000_visit_two_parts.sql, which MESITA-7789
-- dropped when Activity listed rewards and bills apart; Pato's outline of
-- 2026-12-26 joins them again. New since then: the story stamp (MESITA-8040)
-- and the number that fills the card, so the row reads "4 of 7".
--
-- One defaulted argument. p_rewards false (every caller before this, and
-- every phone build already installed) answers the rows exactly as they
-- were. The money figures read place_visit_rows, untouched.
--
-- No data is lost: one function is replaced, no table or column is touched.
-- Undo: drop this function and run the create function, revoke and grant of
-- 20270211230300_place_monitor_list_six_arguments.sql again.

drop function public.place_monitor_list(uuid, boolean, text, text, uuid, jsonb);
create function public.place_monitor_list(
  p_place_id uuid, p_livemode boolean, p_kind text, p_customer text default null, p_id uuid default null, p_before jsonb default null,
  p_rewards boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_rank integer := coalesce((p_before ->> 'rank')::integer, 0);
  v_at timestamptz := (p_before ->> 'at')::timestamptz;
  v_id uuid := (p_before ->> 'id')::uuid;
  v_rows jsonb;
  v_next jsonb;
  v_tz text;
begin
  if p_kind not in ('visits', 'vouchers', 'gifts', 'payments', 'credits') then
    raise exception 'place_monitor_list: kind must be visits, vouchers, gifts, payments or credits';
  end if;

  if p_kind = 'visits' and p_rewards then
    select coalesce((select n.name from pg_timezone_names n where n.name = nullif(btrim(p.timezone), '')), 'America/Mexico_City')
      into v_tz from public.places p where p.id = p_place_id;
  end if;

  with paid as (
    select t.* from public.place_visit_rows(p_place_id, p_livemode) t where p_kind = 'visits'
  ), first_paid as (
    -- The first bill a guest paid on each of the place's days: the one that
    -- carries that day's card part.
    select distinct on (t.consumer_id, (t.at at time zone v_tz)::date)
           t.consumer_id, (t.at at time zone v_tz)::date as day, t.id
      from paid t
     where p_rewards
     order by t.consumer_id, (t.at at time zone v_tz)::date, t.at, t.id
  ), rewards as (
    -- One visit's card part: the count the card reached, the number that fills
    -- it (a closed cycle's is the count its reward was given at), whether a
    -- story gave a second stamp, and whether the reward was given.
    select v.id, v.created_at, v.consumer_id, fp.id as bill_id,
           jsonb_build_object(
             'visits', max(e.visits) filter (where e.kind in ('visit', 'story')),
             'visits_to_fill', max(coalesce(
               (select g.visits from public.reward_events g
                 where g.membership_id = e.membership_id and g.cycle = e.cycle and g.kind = 'redeemed' limit 1),
               case when m.cycle = e.cycle then m.visits_to_fill end,
               e.visits)),
             'story', bool_or(e.kind = 'story'),
             'full', bool_or(e.kind = 'full'),
             'given', bool_or(e.kind = 'redeemed')) as part
      from public.place_visits v
      join public.reward_events e on e.visit_id = v.id
      join public.reward_memberships m on m.id = e.membership_id
      left join first_paid fp on fp.consumer_id = v.consumer_id and fp.day = v.local_day
     where p_kind = 'visits' and p_rewards and v.place_id = p_place_id
     group by v.id, fp.id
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
           || case when p_rewards then jsonb_build_object('reward', w.part) else '{}'::jsonb end as payload,
           coalesce((select jsonb_agg(jsonb_build_object('kind', 'payment', 'id', p.id) order by p.created_at)
                       from public.wallet_payments p
                      where p.bill_id = t.id and p.paid_at is not null), '[]'::jsonb) as links
      from paid t
      left join rewards w on w.bill_id = t.id
    union all
    -- A day the guest's card was stamped and they paid no bill here: a row of
    -- its own. Only a client that asks for the card parts gets these rows.
    select w.id, w.created_at, 0, w.consumer_id, null::uuid,
           jsonb_build_object('status', 'reward', 'ticket_status', null, 'reward', w.part),
           '[]'::jsonb
      from rewards w
     where w.bill_id is null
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
