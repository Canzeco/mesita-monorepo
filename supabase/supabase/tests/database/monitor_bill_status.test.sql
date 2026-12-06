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
-- Arguments: pay_bills.status, charging_at set, ended_by, left_by, not_mine,
-- and optionally the stored pay_bills.cancel_reason (MESITA-5702).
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

select plan(76);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015613', 'mesita-5613-monitor', 'active', 'generating', 'MXN', 'Bill Status Probe');
update public.place_google set google_name = 'Bill Status Probe' where place_id = '00000000-0000-4000-8000-000000015613';

-- One bill of a new guest at the probe place. A new guest each time: a guest
-- holds one accepted bill (pay_bills_one_accepted).
create function pg_temp.bill(p_status text, p_charging boolean, p_ended_by text, p_left_by text, p_not_mine boolean,
                             p_ending boolean default false, p_reason text default null)
returns uuid language plpgsql as $$
declare
  v_place constant uuid := '00000000-0000-4000-8000-000000015613';
  v_consumer uuid := gen_random_uuid();
  v_bill uuid := gen_random_uuid();
  v_paying boolean := p_status in ('accepted', 'paid');
begin
  insert into auth.users (id, email) values (v_consumer, v_consumer::text || '@example.com');
  insert into public.consumers (id, first_name) values (v_consumer, 'Guest ' || left(v_consumer::text, 8));
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, charging_at, paid_at, ended_by, left_by, not_mine, ending_at, cancel_reason)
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
          case when p_ending then now() end, p_reason);
  return v_bill;
end $$;

-- That bill, then what the Monitor's Visits list says about it.
create function pg_temp.monitor_visit(p_status text, p_charging boolean, p_ended_by text, p_left_by text, p_not_mine boolean,
                                      p_reason text default null)
returns text language plpgsql as $$
declare
  v_bill uuid := pg_temp.bill(p_status, p_charging, p_ended_by, p_left_by, p_not_mine, false, p_reason);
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

-- ── The reason the bill stored (MESITA-5702) ────────────────────────────────
-- The stored reason wins over the derived one; every reason a waiter can
-- pick, and the system's wrong-code closure, reads on the Monitor.
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'not_same_person'), 'cancelled/not_same_person', 'stored: not the same person');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'wrong_amount'), 'cancelled/wrong_amount', 'stored: wrong amount');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'guest_left'), 'cancelled/guest_left', 'stored: guest left');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'technical_problem'), 'cancelled/technical_problem', 'stored: technical problem');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'guest_asked'), 'cancelled/guest_asked', 'stored: guest asked');
select is(pg_temp.monitor_visit('cancelled', false, 'waiter', null, false, 'other'), 'cancelled/other', 'stored: other');
select is(pg_temp.monitor_visit('expired', false, 'waiter', null, false, 'wrong_code_limit'), 'cancelled/wrong_code_limit', 'stored: too many wrong waiter codes');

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

-- ── pay_bill_end stores the reason (MESITA-5702) ────────────────────────────
-- One running bill, ended by p_by with an optional reason and note, then
-- `outcome or code | status | cancel_reason | cancel_note` as stored.
create function pg_temp.end_with(p_by text, p_reason text default null, p_note text default null,
                                 p_status text default 'sent', p_late boolean default false)
returns text language plpgsql as $$
declare
  v_place constant uuid := '00000000-0000-4000-8000-000000015613';
  v_bill uuid := pg_temp.bill(p_status, false, null, null, false);
  v_consumer uuid := (select consumer_id from public.pay_bills where id = v_bill);
  r jsonb;
  b public.pay_bills;
begin
  r := public.pay_bill_end(v_bill, p_by,
         case when p_by = 'guest' then null else v_place end,
         case when p_by = 'guest' then v_consumer end,
         now() + case when p_late then interval '11 minutes' else interval '0' end,
         p_reason, p_note);
  select * into b from public.pay_bills where id = v_bill;
  return coalesce(r ->> 'outcome', r ->> 'code') || '|' || b.status || '|'
         || coalesce(b.cancel_reason, 'null') || '|' || coalesce(b.cancel_note, 'null');
end $$;

-- With no reason it stores what the bill read answered before: the key who
-- ended it gives.
select is(pg_temp.end_with('guest'), 'ended|cancelled|guest_cancelled|null', 'no reason: the guest''s ✕ stores guest_cancelled');
select is(pg_temp.end_with('waiter'), 'ended|cancelled|waiter_cancelled|null', 'no reason: the waiter''s ✕ stores waiter_cancelled');
select is(pg_temp.end_with('timer', p_late => true), 'ended|cancelled|timed_out|null', 'no reason: the clock stores timed_out');
select is(pg_temp.end_with('left:guest'), 'ended|cancelled|guest_disconnected|null', 'no reason: a silent guest stores guest_disconnected');
select is(pg_temp.end_with('left:waiter'), 'ended|cancelled|waiter_disconnected|null', 'no reason: a silent waiter stores waiter_disconnected');
select is(pg_temp.end_with('timer', p_status => 'accepted', p_late => true), 'ended|expired|timed_out|null', 'no reason: an accepted bill the clock ended stores timed_out');

-- A reason and a note are stored with the ending.
select is(pg_temp.end_with('waiter', 'wrong_amount', 'Showed 1,500, the check says 1,250'),
  'ended|cancelled|wrong_amount|Showed 1,500, the check says 1,250', 'the waiter''s reason and note are stored');
select is(pg_temp.end_with('waiter', 'guest_left', null, 'accepted'), 'ended|cancelled|guest_left|null', 'an accepted bill stores the waiter''s reason');
select is(pg_temp.end_with('waiter', 'other', '   '), 'ended|cancelled|other|null', 'a blank note is none');

-- Data loss: a reason outside the list, or a note too long, ends nothing.
select is(pg_temp.end_with('waiter', 'bogus'), 'bad_request|sent|null|null', 'a reason outside the list is refused and the bill runs on');
select is(pg_temp.end_with('waiter', 'wrong_amount', repeat('x', 141)), 'bad_request|sent|null|null', 'a note over 140 characters is refused and the bill runs on');
select is(pg_temp.end_with('waiter', 'wrong_amount', repeat('x', 140)), 'ended|cancelled|wrong_amount|' || repeat('x', 140), 'a note of 140 characters is stored');

-- The guest's "not my bill" stores not_my_bill (pay_bill_decline).
create function pg_temp.not_mine() returns text language plpgsql as $$
declare
  v_bill uuid := pg_temp.bill('sent', false, null, null, false);
  r jsonb;
begin
  r := public.pay_bill_decline(v_bill, (select consumer_id from public.pay_bills where id = v_bill), 1, true);
  return (r ->> 'outcome') || '|' || (select cancel_reason from public.pay_bills where id = v_bill);
end $$;
select is(pg_temp.not_mine(), 'declined|not_my_bill', 'not my bill stores not_my_bill');

-- The table refuses a reason that is not a key, a reason on a running bill,
-- and a note too long.
select throws_ok($$select pg_temp.bill('cancelled', false, 'waiter', null, false, false, 'bogus')$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_cancel_reason_known"',
  'refused: a reason that is not a key');
select throws_ok($$select pg_temp.bill('sent', false, null, null, false, false, 'wrong_amount')$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_cancel_reason_ended"',
  'refused: a reason on a bill still running');
select throws_ok($$update public.pay_bills set cancel_note = repeat('x', 141)
                    where id = (select id from public.pay_bills
                                 where place_id = '00000000-0000-4000-8000-000000015613' and cancel_reason = 'wrong_amount' limit 1)$$, '23514',
  'new row for relation "pay_bills" violates check constraint "pay_bills_cancel_note_short"',
  'refused: a note over 140 characters');

-- Whoever wrote it, no ended bill is left without a reason.
select is(
  (select count(*)::integer from public.pay_bills where status in ('cancelled', 'expired') and cancel_reason is null),
  0,
  'every cancelled or expired bill carries a reason');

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

-- ── The waiter and the note (MESITA-5799) ───────────────────────────────────
-- Two more places: the waiter's own, and another. Their bills stay off the
-- probe place, whose paid bill is counted above.
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015799', 'mesita-5799-waiter', 'active', 'generating', 'MXN', 'Waiter Probe'),
  ('00000000-0000-4000-8000-000000025799', 'mesita-5799-other', 'active', 'generating', 'MXN', 'Other Waiter Probe');
insert into public.place_waiter_codes (id, place_id, name, code_hash, disabled_at) values
  ('00000000-0000-4000-8000-0000000a5799', '00000000-0000-4000-8000-000000015799', 'Ana', repeat('a', 64), null),
  ('00000000-0000-4000-8000-0000000b5799', '00000000-0000-4000-8000-000000015799', 'Beto', repeat('b', 64), now()),
  ('00000000-0000-4000-8000-0000000c5799', '00000000-0000-4000-8000-000000025799', 'Carla', repeat('c', 64), null);

-- One bill of a new guest at p_place: paid, or cancelled by the waiter with a
-- reason and a note; handled by p_code (null: no code was entered).
create function pg_temp.waiter_bill(p_place uuid, p_paid boolean, p_code uuid,
                                    p_reason text default null, p_note text default null)
returns uuid language plpgsql as $$
declare
  v_consumer uuid := gen_random_uuid();
  v_bill uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (v_consumer, v_consumer::text || '@example.com');
  insert into public.consumers (id, first_name) values (v_consumer, 'Guest ' || left(v_consumer::text, 8));
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, charging_at, paid_at, ended_by, waiter_code_id, cancel_reason, cancel_note)
  values (v_bill, v_consumer, p_place, false, 'mxn', case when p_paid then 'paid' else 'cancelled' end, 1, 15000, 0, '{}'::jsonb,
          repeat('d', 64), now() + interval '10 minutes', now() + interval '10 minutes',
          case when p_paid then 'cash' end, case when p_paid then 0 end, case when p_paid then 15000 end,
          case when p_paid then 0 end, case when p_paid then now() end, case when p_paid then now() end,
          case when p_paid then now() end, case when p_paid then null else 'waiter' end,
          p_code, p_reason, p_note);
  return v_bill;
end $$;

-- What the place's Monitor › Visits says about one bill: its payload.
create function pg_temp.visit_payload(p_place uuid, p_bill uuid) returns jsonb language sql as $$
  select r -> 'payload'
    from jsonb_array_elements(public.place_monitor_list(p_place, false, 'visits', null, p_bill) -> 'rows') r
$$;

select is(
  pg_temp.visit_payload('00000000-0000-4000-8000-000000015799',
    pg_temp.waiter_bill('00000000-0000-4000-8000-000000015799', true, '00000000-0000-4000-8000-0000000a5799')) ->> 'waiter_name',
  'Ana', 'a paid visit names the waiter whose code handled it');
select is(
  (select array_agg(t.waiter_name order by t.waiter_name) from public.place_visit_rows('00000000-0000-4000-8000-000000015799', false) t),
  array['Ana'], 'place_visit_rows names the waiter of a paid visit');
select ok(
  (select p ? 'waiter_name' and p -> 'waiter_name' = 'null'::jsonb
     from pg_temp.visit_payload('00000000-0000-4000-8000-000000015799',
            pg_temp.waiter_bill('00000000-0000-4000-8000-000000015799', true, null)) p),
  'a visit no code was entered on (every visit before waiter codes) has a null waiter');
select is(
  pg_temp.visit_payload('00000000-0000-4000-8000-000000015799',
    pg_temp.waiter_bill('00000000-0000-4000-8000-000000015799', true, '00000000-0000-4000-8000-0000000b5799')) ->> 'waiter_name',
  'Beto', 'a disabled code still names the visits it handled');
select is(
  (select p ->> 'cancel_reason' || '|' || (p ->> 'cancel_note') || '|' || (p ->> 'waiter_name')
     from pg_temp.visit_payload('00000000-0000-4000-8000-000000015799',
            pg_temp.waiter_bill('00000000-0000-4000-8000-000000015799', false, '00000000-0000-4000-8000-0000000a5799',
                                'wrong_amount', '<b>1,500</b> on the screen')) p),
  'wrong_amount|<b>1,500</b> on the screen|Ana', 'a cancelled visit carries its reason, the note as written, and the waiter');
select ok(
  (select p -> 'cancel_note' = 'null'::jsonb
     from pg_temp.visit_payload('00000000-0000-4000-8000-000000015799',
            pg_temp.waiter_bill('00000000-0000-4000-8000-000000015799', false, null, 'guest_left')) p),
  'a cancelled visit with no note has a null note');

-- Auth: the names stay at their place. Another place's list never carries
-- them, and a code names only bills at the place that owns it.
select is(
  (select count(*)::integer
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000025799', false, 'visits') -> 'rows') r
    where r -> 'payload' ->> 'waiter_name' in ('Ana', 'Beto')),
  0, 'another place''s Monitor never reads this place''s waiter names');
select is(
  pg_temp.visit_payload('00000000-0000-4000-8000-000000025799',
    pg_temp.waiter_bill('00000000-0000-4000-8000-000000025799', true, '00000000-0000-4000-8000-0000000a5799')) ->> 'waiter_name',
  null, 'a code from another place names no bill here');
select ok(
  not has_function_privilege('anon', 'public.place_visit_rows(uuid,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_visit_rows(uuid,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb)', 'execute'),
  'the names are read only through the place''s Monitor door: neither function is callable by a client role');

select * from finish();
rollback;
