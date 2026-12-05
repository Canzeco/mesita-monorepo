-- MESITA-5544 (Tickets F3; Pato, 2026-12-04, Genesis F point 17): Monitor's
-- Visits, Vouchers and Gifts rows carry their status from the one ticket
-- catalog (MESITA-5538, _shared/tickets/catalog.ts), next to the stored
-- status they already carry.
--
-- 1. Four pure helpers, the SQL copy of the catalog's mappers. They read no
--    table and answer null for a value the column cannot hold. pgTAP
--    (ticket_status.test.sql) pins each stored value to its catalog key, and
--    _shared/guards/ticket-status-sql.test.ts pins that list to the catalog.
--      ticket_visit_status          = visitTicketStatus
--      ticket_visit_cancel_reason   = visitCancelReason
--      ticket_voucher_status        = voucherTicketStatus
--      ticket_gift_status           = giftTicketStatus
-- 2. place_visit_rows gains the column ticket_status. A `returns table`
--    cannot grow in place, so it is dropped and recreated with every column
--    it had, in the same order, and the new one last: every call main makes
--    still resolves and reads.
-- 3. place_monitor_list adds payload keys: `ticket_status` on visits,
--    vouchers and gifts, and `cancel_reason` on visits (null unless
--    Cancelled). Nothing is removed or renamed, and the rows listed are the
--    same rows. Body copied from 20261204130000_bills_one_row.sql (the live
--    function); only those keys are new.
--
-- No table changes: nothing here touches a stored row.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- pay_bills.status as a visit's catalog status. The handshake's steps (open,
-- sent, declined, accepted) are one In progress.
create or replace function public.ticket_visit_status(p_status text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_status in ('open', 'sent', 'accepted', 'declined') then 'in_progress'
    when p_status = 'paid' then 'completed'
    when p_status in ('cancelled', 'expired') then 'cancelled'
  end
$$;

-- Why a visit ended without payment (the catalog's VISIT_CANCEL_REASONS);
-- null on a visit that is not Cancelled. Same order as visitCancelReason.
create or replace function public.ticket_visit_cancel_reason(
  p_status text, p_ended_by text, p_left_by text, p_not_mine boolean)
returns text language sql immutable set search_path = public as $$
  select case
    when public.ticket_visit_status(p_status) is distinct from 'cancelled' then null
    when p_not_mine is true then 'not_my_bill'
    when p_ended_by = 'guest' then 'guest_cancelled'
    when p_ended_by = 'waiter' then 'waiter_cancelled'
    when p_ended_by = 'timer' or p_status = 'expired' then 'timed_out'
    when p_left_by = 'guest' then 'guest_disconnected'
    when p_left_by = 'waiter' then 'waiter_disconnected'
    else 'closed'
  end
$$;

-- wallet_purchases.status as a voucher's catalog status. p_bonus_available_at
-- is when the purchase's bonus entry lands (null with no bonus). A refund
-- reads Refunded whether whole or in part, and whatever a dispute says after
-- it. needs_review never paid is still Processing; paid, it is a refund.
-- Disputed: Stripe's dispute statuses while the bank has not decided
-- (OPEN_DISPUTE_STATUSES).
create or replace function public.ticket_voucher_status(
  p_status text, p_dispute_status text, p_paid_at timestamptz, p_bonus_available_at timestamptz,
  p_now timestamptz)
returns text language sql immutable set search_path = public as $$
  select case
    when p_status in ('opening', 'open') then 'processing'
    when p_status in ('failed', 'expired') then 'failed'
    when p_status in ('refunded', 'partly_refunded') then 'refunded'
    when p_status = 'needs_review' then case when p_paid_at is not null then 'refunded' else 'processing' end
    when p_status = 'paid' then case
      when p_dispute_status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review')
        then 'disputed'
      when p_bonus_available_at is not null and p_bonus_available_at > p_now then 'paid_bonus_pending'
      else 'completed'
    end
  end
$$;

-- wallet_gifts.status as a gift's catalog status.
create or replace function public.ticket_gift_status(p_status text)
returns text language sql immutable set search_path = public as $$
  select case p_status
    when 'open' then 'sent'
    when 'claimed' then 'received'
    when 'taken_back' then 'taken_back'
  end
$$;

revoke all on function public.ticket_visit_status(text) from public, anon, authenticated;
revoke all on function public.ticket_visit_cancel_reason(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.ticket_voucher_status(text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.ticket_gift_status(text) from public, anon, authenticated;
grant execute on function public.ticket_visit_status(text) to service_role;
grant execute on function public.ticket_visit_cancel_reason(text, text, text, boolean) to service_role;
grant execute on function public.ticket_voucher_status(text, text, timestamptz, timestamptz, timestamptz) to service_role;
grant execute on function public.ticket_gift_status(text) to service_role;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- A Visit is a paid bill (MESITA-5452: pay_bills is the bill and its payment).
drop function if exists public.place_visit_rows(uuid, boolean);
create function public.place_visit_rows(p_place_id uuid, p_livemode boolean)
returns table(id uuid, consumer_id uuid, at timestamptz, status text, bill_cents integer, tip_cents integer,
              credit_cents integer, cash_bill_cents integer, cash_tip_cents integer, card_bill_cents integer,
              card_tip_cents integer, ticket text, refunded_cents bigint, ticket_status text)
language sql stable security definer set search_path = public as $$
  select b.id, b.consumer_id, coalesce(b.paid_at, b.created_at), b.status, b.bill_cents, b.tip_cents,
         coalesce(b.credit_cents, 0),
         case when b.tender = 'cash' then coalesce(b.cash_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'cash' then b.tip_cents else 0 end,
         case when b.tender = 'card' then coalesce(b.card_cents, 0) - b.tip_cents else 0 end,
         case when b.tender = 'card' then b.tip_cents else 0 end,
         b.ticket,
         (select coalesce(sum(p.refunded_cents + p.credit_refunded_cents), 0)::bigint
            from public.wallet_payments p where p.bill_id = b.id and p.paid_at is not null),
         public.ticket_visit_status(b.status)
    from public.pay_bills b
   where b.place_id = p_place_id and b.livemode = p_livemode and b.status = 'paid'
$$;

revoke all on function public.place_visit_rows(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_visit_rows(uuid, boolean) to service_role;

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Business › Monitor: a visit's cashback and payments follow the bill. Visits,
-- vouchers and gifts carry `ticket_status`, the catalog's key; a visit also
-- `cancel_reason`, set when it is Cancelled: the two names every bill read
-- carries (MESITA-5543).
create or replace function public.place_monitor_list(
  p_place_id uuid, p_livemode boolean, p_kind text, p_customer text default null, p_id uuid default null, p_before jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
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

  with base as (
    -- Visits: the paid bills place_visit_rows keeps (MESITA-4682), with how
    -- each was settled. MESITA-5456: no bill is split; 'split', 'shares' and
    -- 'shares_total_cents' stay constant for the Business app.
    select t.id, t.at, 0 as rank,
           t.consumer_id, null::uuid as other_id,
           jsonb_build_object(
             'status', t.status,
             'ticket_status', t.ticket_status,
             'cancel_reason', null,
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
      from public.place_visit_rows(p_place_id, p_livemode) t
     where p_kind = 'visits'
    union all
    -- MESITA-5275: a checkout that ended Not paid, with why: who ended it
    -- (ended_by guest · waiter · timer), the side that went silent (left_by),
    -- or the guest's "not my bill". Nothing was paid, so no links.
    select pb.id, pb.updated_at, 0, pb.consumer_id, null::uuid,
           jsonb_build_object(
             'status', 'not_paid',
             'ticket_status', public.ticket_visit_status(st.state),
             'cancel_reason', public.ticket_visit_cancel_reason(st.state, pb.ended_by, pb.left_by, pb.not_mine),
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
