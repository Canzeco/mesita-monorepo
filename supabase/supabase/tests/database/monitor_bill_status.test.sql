-- MESITA-5613 — the bill's status rule exists twice: billState() in
-- _shared/bills/pay-bill.ts answers the four bill reads, and place_monitor_list
-- holds a SQL copy of it (the lateral of its not-paid branch, next to
-- place_visit_rows for the paid ones) that answers Business › Monitor. A
-- waiter reads the Monitor to know whether a bill is paid (money), so this
-- file pins the SQL copy, row by row, and a second test holds the pins to
-- billState().
--
-- THE PIN LINES ARE READ BY A SECOND TEST. Each `select is(pg_temp.monitor_visit(`
-- line below is also parsed by _shared/bills/pay-bill.test.ts, which builds
-- the same bill, asks billTicket() and refuses a different answer. Keep one
-- call per line, literals only.
--
-- Arguments: pay_bills.status, charging_at set, ended_by, left_by, not_mine.
-- Answer: what the Monitor's Visits list says for that bill, as
-- `ticket_status/cancel_reason` ('none' with no reason), or 'not listed'.
-- 'not listed' is a bill still In progress: the Monitor lists a bill once it
-- is paid or over.
--
-- Not pinned, because no writer produces it: an accepted bill with not_mine
-- true and nobody who ended it. pay_bill_decline is the only writer of
-- not_mine and it writes status 'cancelled' and ended_by 'guest' in the same
-- statement. For that row the SQL says Cancelled and billState() In progress.
--
-- Not pinned for the same reason: an accepted bill with ending_at set and
-- neither ended_by nor left_by. pay_bill_end writes ending_at together with
-- ended_by or left_by. For that row billState() says Cancelled and the
-- Monitor, which never reads ending_at, leaves the bill out.

begin;

create extension if not exists pgtap with schema public;

select plan(31);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015613', 'mesita-5613-monitor', 'active', 'generating', 'MXN', 'Bill Status Probe');
update public.place_google set google_name = 'Bill Status Probe' where place_id = '00000000-0000-4000-8000-000000015613';

-- One bill of a new guest at the probe place, then what the Monitor's Visits
-- list says about it. A new guest each time: a guest holds one accepted bill
-- (pay_bills_one_accepted).
create function pg_temp.monitor_visit(p_status text, p_charging boolean, p_ended_by text, p_left_by text, p_not_mine boolean)
returns text language plpgsql as $$
declare
  v_place constant uuid := '00000000-0000-4000-8000-000000015613';
  v_consumer uuid := gen_random_uuid();
  v_bill uuid := gen_random_uuid();
  v_paying boolean := p_status in ('accepted', 'paid');
  v_out text;
begin
  insert into auth.users (id, email) values (v_consumer, v_consumer::text || '@example.com');
  insert into public.consumers (id, full_name) values (v_consumer, 'Guest ' || left(v_consumer::text, 8));
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, charging_at, paid_at, ended_by, left_by, not_mine)
  values (v_bill, v_consumer, v_place, false, 'mxn', p_status, 1, 15000, 0, '{}'::jsonb,
          repeat('d', 64), now() + interval '10 minutes', now() + interval '10 minutes',
          case when v_paying then 'cash' end,
          case when v_paying then 0 end,
          case when v_paying then 15000 end,
          case when v_paying then 0 end,
          case when v_paying then now() end,
          case when p_charging then now() end,
          case when p_status = 'paid' then now() end,
          p_ended_by, p_left_by, p_not_mine);
  select coalesce(
           string_agg(coalesce(r -> 'payload' ->> 'ticket_status', 'no status') || '/'
                      || coalesce(r -> 'payload' ->> 'cancel_reason', 'none'), ' + '),
           'not listed')
    into v_out
    from jsonb_array_elements(public.place_monitor_list(v_place, false, 'visits', null, v_bill) -> 'rows') r;
  return v_out;
end $$;

-- ── Still running: In progress on every bill read, not on the Monitor yet ───
select is(pg_temp.monitor_visit('open', false, null, null, false), 'not listed', 'an open bill is not a visit yet');
select is(pg_temp.monitor_visit('sent', false, null, null, false), 'not listed', 'a sent bill is not a visit yet');
select is(pg_temp.monitor_visit('declined', false, null, null, false), 'not listed', 'a declined bill is not a visit yet');
select is(pg_temp.monitor_visit('accepted', false, null, null, false), 'not listed', 'an accepted bill is not a visit yet');
select is(pg_temp.monitor_visit('accepted', true, null, null, false), 'not listed', 'a payment going through is not a visit yet');

-- ── Paid ────────────────────────────────────────────────────────────────────
select is(pg_temp.monitor_visit('paid', true, null, null, false), 'completed/none', 'a paid bill is Completed, listed once');

-- ── Accepted, then ended ────────────────────────────────────────────────────
select is(pg_temp.monitor_visit('accepted', true, 'guest', null, false), 'in_progress/none', 'accepted with a payment going through is In progress whoever ended it');
select is(pg_temp.monitor_visit('accepted', true, 'timer', null, false), 'in_progress/none', 'accepted with a payment going through is In progress past the clock');
select is(pg_temp.monitor_visit('accepted', true, null, 'waiter', false), 'in_progress/none', 'accepted with a payment going through is In progress with a silent side');
select is(pg_temp.monitor_visit('accepted', false, 'guest', null, false), 'cancelled/guest_cancelled', 'accepted and the guest ended it');
select is(pg_temp.monitor_visit('accepted', false, 'waiter', null, false), 'cancelled/waiter_cancelled', 'accepted and the waiter ended it');
select is(pg_temp.monitor_visit('accepted', false, 'timer', null, false), 'cancelled/timed_out', 'accepted and the clock ended it');
select is(pg_temp.monitor_visit('accepted', false, null, 'guest', false), 'cancelled/guest_disconnected', 'accepted and the guest went silent');
select is(pg_temp.monitor_visit('accepted', false, null, 'waiter', false), 'cancelled/waiter_disconnected', 'accepted and the waiter went silent');

-- ── Ended before the guest's Pay ────────────────────────────────────────────
select is(pg_temp.monitor_visit('open', false, 'waiter', null, false), 'cancelled/waiter_cancelled', 'an open bill the waiter ended');
select is(pg_temp.monitor_visit('open', false, null, 'waiter', false), 'cancelled/waiter_disconnected', 'an open bill whose waiter went silent');
select is(pg_temp.monitor_visit('sent', false, 'guest', null, false), 'cancelled/guest_cancelled', 'a sent bill the guest ended');
select is(pg_temp.monitor_visit('sent', false, 'timer', null, false), 'cancelled/timed_out', 'a sent bill the clock ended');
select is(pg_temp.monitor_visit('declined', false, null, 'guest', false), 'cancelled/guest_disconnected', 'a declined bill whose guest went silent');

-- ── Cancelled ───────────────────────────────────────────────────────────────
select is(pg_temp.monitor_visit('cancelled', false, 'guest', null, true), 'cancelled/not_my_bill', 'cancelled: not the guest''s bill');
select is(pg_temp.monitor_visit('cancelled', false, 'guest', null, false), 'cancelled/guest_cancelled', 'cancelled by the guest');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false), 'cancelled/waiter_cancelled', 'cancelled by the waiter');
select is(pg_temp.monitor_visit('cancelled', false, 'timer', null, false), 'cancelled/timed_out', 'cancelled by the clock');
select is(pg_temp.monitor_visit('cancelled', false, null, 'guest', false), 'cancelled/guest_disconnected', 'cancelled: the guest went silent');
select is(pg_temp.monitor_visit('cancelled', false, null, 'waiter', false), 'cancelled/waiter_disconnected', 'cancelled: the waiter went silent');
select is(pg_temp.monitor_visit('cancelled', false, null, null, false), 'cancelled/closed', 'cancelled with no record of who');

-- ── Expired ─────────────────────────────────────────────────────────────────
select is(pg_temp.monitor_visit('expired', false, null, null, false), 'cancelled/timed_out', 'expired with no record of who');
select is(pg_temp.monitor_visit('expired', false, 'timer', null, false), 'cancelled/timed_out', 'expired by the clock');
select is(pg_temp.monitor_visit('expired', false, 'guest', null, false), 'cancelled/guest_cancelled', 'expired after the guest ended it');

-- ── place_visit_rows: the paid bills, and only them ─────────────────────────
select is(
  (select array_agg(t.status || '/' || t.ticket_status)
     from public.place_visit_rows('00000000-0000-4000-8000-000000015613', false) t),
  array['paid/completed'],
  'place_visit_rows: of every bill above only the paid one is a visit, and it is Completed');
select is(
  (select count(*)::integer
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015613', false, 'visits') -> 'rows') r
    where r -> 'payload' ->> 'status' = 'paid'),
  1,
  'Monitor: no bill that is not paid reads paid');

select * from finish();
rollback;
