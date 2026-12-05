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
-- REFUSED BY THE TABLE (MESITA-5632). Four rows on which the two rules would
-- disagree, or the Monitor would list a bill wrongly, cannot be stored; the
-- CHECK constraints of 20261218020000_pay_bills_state_checks.sql refuse them,
-- and the last section but one here pins each refusal on INSERT and on UPDATE:
--   a paid bill with ended_by or left_by (the Monitor would list it twice);
--   an accepted bill with a payment going through and ended_by or left_by
--     (listed as not paid while its status reads In progress);
--   not_mine without the guest's cancel (the SQL says Cancelled, billState()
--     In progress on an accepted bill);
--   ending_at with neither ended_by nor left_by (billState() says Cancelled
--     on an accepted bill, the Monitor leaves it out).

begin;

create extension if not exists pgtap with schema public;

select plan(43);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015613', 'mesita-5613-monitor', 'active', 'generating', 'MXN', 'Bill Status Probe');
update public.place_google set google_name = 'Bill Status Probe' where place_id = '00000000-0000-4000-8000-000000015613';

-- One bill of a new guest at the probe place. A new guest each time: a guest
-- holds one accepted bill (pay_bills_one_accepted).
create function pg_temp.bill(p_status text, p_charging boolean, p_ended_by text, p_left_by text, p_not_mine boolean,
                             p_ending boolean default false)
returns uuid language plpgsql as $$
declare
  v_place constant uuid := '00000000-0000-4000-8000-000000015613';
  v_consumer uuid := gen_random_uuid();
  v_bill uuid := gen_random_uuid();
  v_paying boolean := p_status in ('accepted', 'paid');
begin
  insert into auth.users (id, email) values (v_consumer, v_consumer::text || '@example.com');
  insert into public.consumers (id, full_name) values (v_consumer, 'Guest ' || left(v_consumer::text, 8));
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, charging_at, paid_at, ended_by, left_by, not_mine, ending_at)
  values (v_bill, v_consumer, v_place, false, 'mxn', p_status, 1, 15000, 0, '{}'::jsonb,
          repeat('d', 64), now() + interval '10 minutes', now() + interval '10 minutes',
          case when v_paying then 'cash' end,
          case when v_paying then 0 end,
          case when v_paying then 15000 end,
          case when v_paying then 0 end,
          case when v_paying then now() end,
          case when p_charging then now() end,
          case when p_status = 'paid' then now() end,
          p_ended_by, p_left_by, p_not_mine,
          case when p_ending then now() end);
  return v_bill;
end $$;

-- That bill, then what the Monitor's Visits list says about it.
create function pg_temp.monitor_visit(p_status text, p_charging boolean, p_ended_by text, p_left_by text, p_not_mine boolean)
returns text language plpgsql as $$
declare
  v_bill uuid := pg_temp.bill(p_status, p_charging, p_ended_by, p_left_by, p_not_mine);
  v_out text;
begin
  select coalesce(
           string_agg(coalesce(r -> 'payload' ->> 'ticket_status', 'no status') || '/'
                      || coalesce(r -> 'payload' ->> 'cancel_reason', 'none'), ' + '),
           'not listed')
    into v_out
    from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015613', false, 'visits', null, v_bill) -> 'rows') r;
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

-- ── Refused by the table (MESITA-5632) ──────────────────────────────────────
-- Each row breaks one constraint only, named in the error.
select throws_ok($$select pg_temp.bill('paid', true, 'guest', null, false)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_paid_not_ended"',
  'refused: a paid bill somebody ended');
select throws_ok($$select pg_temp.bill('paid', true, null, 'waiter', false)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_paid_not_ended"',
  'refused: a paid bill with a silent side');
select throws_ok($$select pg_temp.bill('accepted', true, 'guest', null, false)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_charging_not_ended"',
  'refused: a payment going through that the guest ended');
select throws_ok($$select pg_temp.bill('accepted', true, 'timer', null, false)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_charging_not_ended"',
  'refused: a payment going through that the clock ended');
select throws_ok($$select pg_temp.bill('accepted', true, null, 'waiter', false)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_charging_not_ended"',
  'refused: a payment going through with a silent side');
select throws_ok($$select pg_temp.bill('accepted', false, null, null, true)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_not_mine_guest_cancelled"',
  'refused: an accepted bill that is not the guest''s and nobody ended');
select throws_ok($$select pg_temp.bill('open', false, null, null, true)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_not_mine_guest_cancelled"',
  'refused: not the guest''s bill and still open');
select throws_ok($$select pg_temp.bill('cancelled', false, 'waiter', null, true)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_not_mine_guest_cancelled"',
  'refused: not the guest''s bill, cancelled by somebody else');
select throws_ok($$select pg_temp.bill('accepted', false, null, null, false, true)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_ending_has_who"',
  'refused: an accepted bill being ended by nobody');
select throws_ok($$select pg_temp.bill('cancelled', false, null, null, false, true)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_ending_has_who"',
  'refused: an ending with no record of who');
select lives_ok($$select pg_temp.bill('cancelled', false, 'waiter', null, false, true)$$,
  'stored: what pay_bill_end writes for an accepted bill, an ending and who');

-- The same four by UPDATE, on the bills pinned above.
select throws_ok($$update public.pay_bills set ended_by = 'guest'
                    where id = (select id from public.pay_bills
                                 where place_id = '00000000-0000-4000-8000-000000015613' and status = 'paid')$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_paid_not_ended"',
  'refused: ending a paid bill');
select throws_ok($$update public.pay_bills set left_by = 'guest'
                    where id = (select id from public.pay_bills
                                 where place_id = '00000000-0000-4000-8000-000000015613' and status = 'accepted' and charging_at is not null)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_charging_not_ended"',
  'refused: ending a payment going through');
select throws_ok($$update public.pay_bills set not_mine = true
                    where id = (select id from public.pay_bills
                                 where place_id = '00000000-0000-4000-8000-000000015613' and status = 'accepted' and charging_at is null and ended_by is null and left_by is null)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_not_mine_guest_cancelled"',
  'refused: marking an accepted bill not the guest''s');
select throws_ok($$update public.pay_bills set ending_at = now()
                    where id = (select id from public.pay_bills
                                 where place_id = '00000000-0000-4000-8000-000000015613' and status = 'accepted' and charging_at is null and ended_by is null and left_by is null)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_ending_has_who"',
  'refused: an ending on an accepted bill with no record of who');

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
