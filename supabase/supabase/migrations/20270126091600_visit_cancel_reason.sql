-- MESITA-5702 (Genesis E4, point 16; E3; Pato, 2026-12-04): a cancelled
-- visit stores one reason and an optional note, set where the bill ends.
-- When a checkout is rejected the waiter picks a reason; the bill keeps it
-- and Monitor › Visits shows it. A checkout that ends because a side left
-- says why.
--
-- Until now no reason was stored: visitCancelReason() in the ticket catalog
-- (_shared/tickets/catalog.ts) and its SQL copy ticket_visit_cancel_reason
-- (20261206113000_monitor_ticket_status.sql) derived one of seven keys from
-- ended_by, left_by, not_mine and status on every read.
--
-- 1. pay_bills gains cancel_reason (a key of the catalog's
--    VISIT_CANCEL_REASONS) and cancel_note (at most 140 characters). Both
--    null on a bill that is not cancelled or expired. Nullable, no default:
--    the table is not rewritten.
-- 2. ticket_visit_cancel_reasons() is the SQL copy of the catalog's keys: the
--    seven derived ones, the waiter's six (not_same_person, wrong_amount,
--    guest_left, technical_problem, guest_asked, other) and the system's
--    wrong_code_limit. pgTAP (ticket_status.test.sql) pins the list and
--    _shared/guards/ticket-status-sql.test.ts holds the pin to the catalog.
-- 3. ticket_visit_cancel_reason gains a five-argument form whose last
--    argument is the stored reason: it answers the stored reason when it is
--    one of the keys and derives as before otherwise (= visitCancelReason,
--    which reads `cancel_reason` the same way). The four-argument form is
--    unchanged. The five-argument form has no default, so a four-argument
--    call still names exactly one function.
-- 4. A BEFORE trigger fills the derived reason on any row that becomes
--    cancelled or expired with none, so every writer that ends a bill
--    (pay_bill_end, pay_bill_decline's not_my_bill, and any later one) stores
--    one in the same statement, and no ended row is left without.
-- 5. Backfill, one statement: every cancelled or expired row gets the reason
--    the derivation gives it today. updated_at is not touched (Monitor orders
--    the not-paid rows by it). Then the CHECKs are validated.
-- 6. pay_bill_end gains p_reason text default null and p_note text default
--    null, after p_now, so every positional call keeps its meaning. It writes
--    them in the statement that ends the bill. A reason outside the list, or
--    a note over 140 characters, answers bad_request and ends nothing. With
--    no reason the trigger stores what the derivation gives. The old
--    five-argument function is dropped in the same transaction: two forms
--    with defaults would make every existing call ambiguous.
-- 7. place_monitor_list reads the stored reason through the five-argument
--    helper. Body copied from 20261206113000_monitor_ticket_status.sql (the
--    live function); only the visits' not-paid `cancel_reason` line changes.
--
-- Additive and safe on live data: no column dropped, no row deleted, no
-- status moved. Safe to run again.
-- Rollback: recreate the five-argument pay_bill_end and place_monitor_list
-- from 20261204130000 / 20261206113000, drop the trigger, its function, the
-- five-argument helper, ticket_visit_cancel_reasons and the two columns.

-- The ALTER needs pay_bills alone for a moment, and the live checkout polls
-- it: wait at most 20s, as the other pay_bills migrations do.
do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The catalog's VISIT_CANCEL_REASONS keys, in its order.
create or replace function public.ticket_visit_cancel_reasons()
returns text[] language sql immutable set search_path = public as $$
  select array[
    'not_my_bill', 'guest_cancelled', 'waiter_cancelled', 'timed_out', 'guest_disconnected',
    'waiter_disconnected', 'closed',
    'not_same_person', 'wrong_amount', 'guest_left', 'technical_problem', 'guest_asked', 'other',
    'wrong_code_limit'
  ]::text[]
$$;

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
alter table public.pay_bills
  add column if not exists cancel_reason text,
  add column if not exists cancel_note text;

alter table public.pay_bills drop constraint if exists pay_bills_cancel_reason_known;
alter table public.pay_bills add constraint pay_bills_cancel_reason_known
  check (cancel_reason is null or cancel_reason = any (public.ticket_visit_cancel_reasons())) not valid;
alter table public.pay_bills drop constraint if exists pay_bills_cancel_reason_ended;
alter table public.pay_bills add constraint pay_bills_cancel_reason_ended
  check (cancel_reason is null or status in ('cancelled', 'expired')) not valid;
alter table public.pay_bills drop constraint if exists pay_bills_cancel_note_short;
alter table public.pay_bills add constraint pay_bills_cancel_note_short
  check (cancel_note is null or (cancel_reason is not null and char_length(cancel_note) between 1 and 140)) not valid;

comment on column public.pay_bills.cancel_reason is
  'MESITA-5702: why a cancelled or expired bill ended, a key of the ticket catalog''s VISIT_CANCEL_REASONS (ticket_visit_cancel_reasons()). Written where the bill ends (pay_bill_end); the trigger pay_bills_cancel_reason fills the derived key when the writer gave none. Null while the bill runs and on a paid bill.';
comment on column public.pay_bills.cancel_note is
  'MESITA-5702: the waiter''s short note on a cancel, at most 140 characters; null when none was written.';

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The reason a Cancelled visit carries: the stored one when it is a key,
-- else derived (ticket_visit_cancel_reason, four arguments). Null on a visit
-- that is not Cancelled. = visitCancelReason with `cancel_reason`.
create or replace function public.ticket_visit_cancel_reason(
  p_status text, p_ended_by text, p_left_by text, p_not_mine boolean, p_stored text)
returns text language sql immutable set search_path = public as $$
  select case
    when public.ticket_visit_status(p_status) is distinct from 'cancelled' then null
    when p_stored = any (public.ticket_visit_cancel_reasons()) then p_stored
    else public.ticket_visit_cancel_reason(p_status, p_ended_by, p_left_by, p_not_mine)
  end
$$;

revoke all on function public.ticket_visit_cancel_reasons() from public, anon, authenticated;
revoke all on function public.ticket_visit_cancel_reason(text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.ticket_visit_cancel_reasons() to service_role;
grant execute on function public.ticket_visit_cancel_reason(text, text, text, boolean, text) to service_role;

-- ━━━ 4 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- A row that is cancelled or expired with no reason gets the derived one, in
-- the statement that wrote it. Reads nothing but the row. Trigger functions
-- live in schema internal, never an RPC (MESITA-5454). It derives from the raw
-- status where readers derive from the computed state: the two agree because
-- the 4-argument helper looks at status = 'expired' only after ended_by; a
-- change to that order must change this trigger too. It fires only when the
-- status or the reason is written, never on heartbeat or poll writes.
create or replace function internal.pay_bill_cancel_reason_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('cancelled', 'expired') and new.cancel_reason is null then
    new.cancel_reason := public.ticket_visit_cancel_reason(new.status, new.ended_by, new.left_by, new.not_mine);
  end if;
  return new;
end
$$;

revoke all on function internal.pay_bill_cancel_reason_fill() from public, anon, authenticated;

drop trigger if exists pay_bills_cancel_reason on public.pay_bills;
create trigger pay_bills_cancel_reason
  before insert or update of status, cancel_reason on public.pay_bills
  for each row execute function internal.pay_bill_cancel_reason_fill();

-- ━━━ 5 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
update public.pay_bills
   set cancel_reason = public.ticket_visit_cancel_reason(status, ended_by, left_by, not_mine)
 where status in ('cancelled', 'expired') and cancel_reason is null;

alter table public.pay_bills validate constraint pay_bills_cancel_reason_known;
alter table public.pay_bills validate constraint pay_bills_cancel_reason_ended;
alter table public.pay_bills validate constraint pay_bills_cancel_note_short;

-- ━━━ 6 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- THE ONE DOOR (MESITA-5236): either side's ✕, the timer and a silent side.
-- Open, sent or declined: status cancelled + who. Accepted: its payment row
-- fails (the held credit is free), status expired (timer) or cancelled, with
-- end_reason. Paid, or a payment going through: refused. MESITA-5702: the
-- reason and note are stored with the ending; a blank note is none.
drop function if exists public.pay_bill_end(uuid, text, uuid, uuid, timestamptz);
create or replace function public.pay_bill_end(
  p_bill_id uuid, p_by text, p_place_id uuid default null, p_consumer_id uuid default null, p_now timestamptz default now(),
  p_reason text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.pay_bills;
  v_ended text;
  v_left text;
  v_reason text;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_by not in ('guest', 'waiter', 'timer', 'left:guest', 'left:waiter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if (p_reason is not null and not (p_reason = any (public.ticket_visit_cancel_reasons())))
     or char_length(v_note) > 140 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if (p_by = 'guest' and b.consumer_id is distinct from p_consumer_id)
     or (p_by = 'waiter' and b.place_id is distinct from p_place_id)
     or (p_place_id is not null and b.place_id is distinct from p_place_id)
     or (p_consumer_id is not null and b.consumer_id is distinct from p_consumer_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  v_ended := case when p_by in ('guest', 'waiter', 'timer') then p_by end;
  v_left := case when p_by like 'left:%' then substr(p_by, 6) end;
  v_reason := case p_by when 'waiter' then 'rejected' when 'timer' then 'expired' else 'cancelled' end;

  perform public.pay_bill_lock(b.consumer_id);
  perform public.wallet_lock(b.consumer_id, b.place_id);
  select * into b from public.pay_bills where id = p_bill_id for update;

  if b.ended_by is not null or b.left_by is not null then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;
  if b.status = 'paid' then return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', b.id); end if;

  if b.status = 'accepted' then
    if b.charging_at is not null then return jsonb_build_object('ok', false, 'code', 'confirming'); end if;
    if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
    if exists (select 1 from public.wallet_payments where bill_id = b.id and paid_at is not null) then
      return jsonb_build_object('ok', false, 'code', 'paid', 'tab_id', b.id);
    end if;
    update public.wallet_payments
       set status = 'failed', stripe_error = coalesce(stripe_error, 'guest_' || v_reason), updated_at = now()
     where bill_id = b.id and paid_at is null and status in ('opening', 'open');
    update public.pay_bills
       set status = case when v_reason = 'expired' then 'expired' else 'cancelled' end, end_reason = v_reason,
           ending_at = coalesce(ending_at, p_now), ended_by = v_ended, left_by = v_left, updated_at = p_now,
           received_version = null, received_at = null, received_key_hash = null,
           cancel_reason = p_reason, cancel_note = v_note
     where id = b.id;
    raise log '[pay-bill] %', jsonb_build_object('bill_id', b.id, 'from', 'accepted', 'to', 'ended', 'reason', v_reason);
    return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', 'accepted');
  end if;

  if b.status in ('cancelled', 'expired') then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'ended_by', b.ended_by, 'left_by', b.left_by);
  end if;
  if p_by = 'timer' and b.deadline_at > p_now then return jsonb_build_object('ok', false, 'code', 'live'); end if;
  -- took_cents stays: "You took $X, give it back" on the waiter's screen.
  update public.pay_bills set status = 'cancelled', ended_by = v_ended, left_by = v_left, updated_at = p_now,
         received_version = null, received_at = null, received_key_hash = null,
         cancel_reason = p_reason, cancel_note = v_note
   where id = b.id;
  return jsonb_build_object('ok', true, 'outcome', 'ended', 'ended_by', v_ended, 'left_by', v_left, 'status_before', b.status);
end $$;

revoke all on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.pay_bill_end(uuid, text, uuid, uuid, timestamptz, text, text) to service_role;

-- ━━━ 7 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Business › Monitor: a visit's cashback and payments follow the bill. Visits,
-- vouchers and gifts carry `ticket_status`, the catalog's key; a visit also
-- `cancel_reason`, set when it is Cancelled: the stored reason (MESITA-5702),
-- derived for a row that has none.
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
             'cancel_reason', public.ticket_visit_cancel_reason(st.state, pb.ended_by, pb.left_by, pb.not_mine, pb.cancel_reason),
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
