-- MESITA-5544 (Tickets F3) — Monitor's Visits, Vouchers and Gifts rows carry
-- the status of the one ticket catalog (MESITA-5538), next to the stored
-- status. Four SQL helpers are the copy of the catalog's mappers; this file
-- pins every value the three status columns can hold to its catalog key, and
-- a cancelled visit to its reason.
--
-- THE PIN LINES ARE READ BY A SECOND TEST. Each `select is(public.ticket_…`
-- line below is also parsed by _shared/guards/ticket-status-sql.test.ts,
-- which runs the catalog's own mapper on the same arguments and refuses a
-- different answer, a stored value with no line, or a key the catalog does
-- not hold. Keep one call per line, literals only, timestamps in ISO form.

begin;

create extension if not exists pgtap with schema public;

select plan(76);

-- ── Nobody but the service role runs them ───────────────────────────────────
select ok(
  not has_function_privilege('anon', 'public.ticket_visit_status(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_visit_status(text)', 'execute')
  and not has_function_privilege('anon', 'public.ticket_visit_cancel_reason(text,text,text,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_visit_cancel_reason(text,text,text,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.ticket_voucher_status(text,text,timestamptz,timestamptz,timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_voucher_status(text,text,timestamptz,timestamptz,timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.ticket_gift_status(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_gift_status(text)', 'execute'),
  'the four ticket status helpers are service-role only');
select ok(
  not has_function_privilege('anon', 'public.ticket_visit_cancel_reason(text,text,text,boolean,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_visit_cancel_reason(text,text,text,boolean,text)', 'execute')
  and not has_function_privilege('anon', 'public.ticket_visit_cancel_reasons()', 'execute')
  and not has_function_privilege('authenticated', 'public.ticket_visit_cancel_reasons()', 'execute'),
  'MESITA-5702: the stored-reason helper and the reason list are service-role only');
select ok(
  not has_function_privilege('anon', 'public.place_visit_rows(uuid,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_visit_rows(uuid,boolean)', 'execute')
  and has_function_privilege('service_role', 'public.place_visit_rows(uuid,boolean)', 'execute'),
  'place_visit_rows, recreated, is still service-role only');

-- ── Visit: pay_bills.status ─────────────────────────────────────────────────
select is(public.ticket_visit_status('open'), 'in_progress', 'visit: open is In progress');
select is(public.ticket_visit_status('sent'), 'in_progress', 'visit: sent is In progress');
select is(public.ticket_visit_status('accepted'), 'in_progress', 'visit: accepted is In progress');
select is(public.ticket_visit_status('declined'), 'in_progress', 'visit: a declined bill is still In progress');
select is(public.ticket_visit_status('paid'), 'completed', 'visit: paid is Completed');
select is(public.ticket_visit_status('cancelled'), 'cancelled', 'visit: cancelled is Cancelled');
select is(public.ticket_visit_status('expired'), 'cancelled', 'visit: expired is Cancelled');
select is(public.ticket_visit_status('waiting_bill'), null::text, 'visit: a legacy tab word is no status');

-- ── Visit: why it was cancelled ─────────────────────────────────────────────
select is(public.ticket_visit_cancel_reason('cancelled', 'guest', null, true), 'not_my_bill', 'reason: not my bill wins over who ended it');
select is(public.ticket_visit_cancel_reason('cancelled', 'guest', null, false), 'guest_cancelled', 'reason: the guest cancelled');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false), 'waiter_cancelled', 'reason: the waiter cancelled');
select is(public.ticket_visit_cancel_reason('cancelled', 'timer', null, false), 'timed_out', 'reason: the clock ended it');
select is(public.ticket_visit_cancel_reason('expired', null, null, false), 'timed_out', 'reason: an expired bill timed out');
select is(public.ticket_visit_cancel_reason('cancelled', null, 'guest', false), 'guest_disconnected', 'reason: the guest went silent');
select is(public.ticket_visit_cancel_reason('cancelled', null, 'waiter', false), 'waiter_disconnected', 'reason: the waiter went silent');
select is(public.ticket_visit_cancel_reason('cancelled', null, null, false), 'closed', 'reason: closed with no record of who');
select is(public.ticket_visit_cancel_reason('cancelled', null, null, null), 'closed', 'reason: a missing not_mine reads as false');
select is(public.ticket_visit_cancel_reason('paid', 'guest', null, false), null::text, 'reason: a paid visit carries none');
select is(public.ticket_visit_cancel_reason('accepted', null, 'waiter', false), null::text, 'reason: a live visit carries none');

-- ── Visit: the reason the bill stored (MESITA-5702) ─────────────────────────
-- Arguments: status, ended_by, left_by, not_mine, pay_bills.cancel_reason.
-- The stored reason wins; with none, or one that is not a key, it derives.
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'not_same_person'), 'not_same_person', 'stored: the waiter picked not the same person');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'wrong_amount'), 'wrong_amount', 'stored: the waiter picked wrong amount');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'guest_left'), 'guest_left', 'stored: the waiter picked guest left');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'technical_problem'), 'technical_problem', 'stored: the waiter picked technical problem');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'guest_asked'), 'guest_asked', 'stored: the waiter picked guest asked');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'other'), 'other', 'stored: the waiter picked other');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, 'wrong_code_limit'), 'wrong_code_limit', 'stored: too many wrong waiter codes');
select is(public.ticket_visit_cancel_reason('cancelled', 'waiter', null, false, null), 'waiter_cancelled', 'stored: none, so derived');
select is(public.ticket_visit_cancel_reason('expired', 'timer', null, false, 'no_such_reason'), 'timed_out', 'stored: a word that is not a key is derived over');
select is(public.ticket_visit_cancel_reason('paid', null, null, false, 'wrong_amount'), null::text, 'stored: a paid visit carries none');

-- The SQL list of reasons, one line, read by ticket-status-sql.test.ts and
-- held to the catalog's VISIT_CANCEL_REASONS keys, in its order.
select is(public.ticket_visit_cancel_reasons(), array['not_my_bill', 'guest_cancelled', 'waiter_cancelled', 'timed_out', 'guest_disconnected', 'waiter_disconnected', 'closed', 'not_same_person', 'wrong_amount', 'guest_left', 'technical_problem', 'guest_asked', 'other', 'wrong_code_limit']::text[], 'reasons: the catalog''s keys');

-- ── Voucher: wallet_purchases.status ────────────────────────────────────────
-- Arguments: status, dispute_status, paid_at, when the bonus lands, now.
select is(public.ticket_voucher_status('opening', null, null, null, '2026-12-04T12:00:00Z'), 'processing', 'voucher: opening is Processing');
select is(public.ticket_voucher_status('open', null, null, null, '2026-12-04T12:00:00Z'), 'processing', 'voucher: open is Processing');
select is(public.ticket_voucher_status('failed', null, null, null, '2026-12-04T12:00:00Z'), 'failed', 'voucher: failed is Failed');
select is(public.ticket_voucher_status('expired', null, null, null, '2026-12-04T12:00:00Z'), 'failed', 'voucher: expired is Failed');
select is(public.ticket_voucher_status('paid', null, '2026-12-04T10:00:00Z', '2026-12-04T13:00:00Z', '2026-12-04T12:00:00Z'), 'paid_bonus_pending', 'voucher: paid with its bonus still ahead');
select is(public.ticket_voucher_status('paid', null, '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z', '2026-12-04T12:00:00Z'), 'completed', 'voucher: paid and the bonus landed');
select is(public.ticket_voucher_status('paid', null, '2026-12-04T10:00:00Z', '2026-12-04T12:00:00Z', '2026-12-04T12:00:00Z'), 'completed', 'voucher: the bonus lands at this instant');
select is(public.ticket_voucher_status('paid', null, '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'completed', 'voucher: paid with no bonus');
select is(public.ticket_voucher_status('paid', 'needs_response', '2026-12-04T10:00:00Z', '2026-12-04T13:00:00Z', '2026-12-04T12:00:00Z'), 'disputed', 'voucher: an open dispute wins over the bonus');
select is(public.ticket_voucher_status('paid', 'under_review', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: under review is Disputed');
select is(public.ticket_voucher_status('paid', 'warning_needs_response', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: an inquiry to answer is Disputed');
select is(public.ticket_voucher_status('paid', 'warning_under_review', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: an inquiry under review is Disputed');
select is(public.ticket_voucher_status('paid', 'won', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'completed', 'voucher: a dispute won goes back');
select is(public.ticket_voucher_status('paid', 'warning_closed', '2026-12-04T10:00:00Z', '2026-12-04T13:00:00Z', '2026-12-04T12:00:00Z'), 'paid_bonus_pending', 'voucher: a closed inquiry goes back');
select is(public.ticket_voucher_status('refunded', 'lost', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'refunded', 'voucher: refunded is Refunded, whatever the dispute says');
select is(public.ticket_voucher_status('partly_refunded', null, '2026-12-04T10:00:00Z', '2026-12-04T13:00:00Z', '2026-12-04T12:00:00Z'), 'refunded', 'voucher: a part refund is Refunded');
select is(public.ticket_voucher_status('needs_review', null, '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'refunded', 'voucher: needs_review after payment is a refund');
select is(public.ticket_voucher_status('needs_review', null, null, null, '2026-12-04T12:00:00Z'), 'processing', 'voucher: needs_review never paid is still Processing');
-- MESITA-5643, money: a lost dispute never reads as a sale that stands, and an
-- open dispute wins on every purchase that still holds money.
select is(public.ticket_voucher_status('paid', 'lost', '2026-12-04T10:00:00Z', '2026-12-04T13:00:00Z', '2026-12-04T12:00:00Z'), 'disputed', 'voucher: paid with a lost dispute is never Paid, bonus pending');
select is(public.ticket_voucher_status('paid', 'lost', '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z', '2026-12-04T12:00:00Z'), 'disputed', 'voucher: paid with a lost dispute is never Completed');
select is(public.ticket_voucher_status('paid', 'lost', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: paid with a lost dispute and no bonus is Disputed');
select is(public.ticket_voucher_status('needs_review', 'needs_response', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: needs_review after payment with an open dispute is Disputed');
select is(public.ticket_voucher_status('needs_review', 'lost', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'refunded', 'voucher: needs_review after a lost dispute is the refund');
select is(public.ticket_voucher_status('needs_review', 'needs_response', null, null, '2026-12-04T12:00:00Z'), 'processing', 'voucher: needs_review never paid is Processing, whatever the dispute says');
select is(public.ticket_voucher_status('partly_refunded', 'under_review', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'disputed', 'voucher: a part refund with an open dispute is Disputed');
select is(public.ticket_voucher_status('partly_refunded', 'lost', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'refunded', 'voucher: a part refund after a lost dispute is Refunded');
select is(public.ticket_voucher_status('refunded', 'needs_response', '2026-12-04T10:00:00Z', null, '2026-12-04T12:00:00Z'), 'refunded', 'voucher: a whole refund outranks an open dispute');
select is(public.ticket_voucher_status('available', null, null, null, '2026-12-04T12:00:00Z'), null::text, 'voucher: a screen word is no status');

-- ── Gift: wallet_gifts.status ───────────────────────────────────────────────
select is(public.ticket_gift_status('open'), 'sent', 'gift: open is Sent');
select is(public.ticket_gift_status('claimed'), 'received', 'gift: claimed is Received');
select is(public.ticket_gift_status('taken_back'), 'taken_back', 'gift: taken back is Taken back');
select is(public.ticket_gift_status('waiting'), null::text, 'gift: a screen word is no status');

-- ── The Monitor rows ────────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a5544', 'maria.lopez@example.com'),
  ('00000000-0000-4000-8000-0000000b5544', 'ana.ruiz@example.com');
insert into public.consumers (id, full_name) values
  ('00000000-0000-4000-8000-0000000a5544', 'Maria Lopez'),
  ('00000000-0000-4000-8000-0000000b5544', 'Ana Ruiz');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015544', 'mesita-5544-monitor', 'active', 'generating', 'MXN', 'Ticket Status Probe');
update public.place_google set google_name = 'Ticket Status Probe' where place_id = '00000000-0000-4000-8000-000000015544';

-- Three paid vouchers: one whose bonus lands in 3 hours, one whose bonus
-- landed, one the cardholder's bank is disputing.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, paid_at, created_at)
values
  ('00000000-0000-4000-8000-000000115544', '00000000-0000-4000-8000-0000000a5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'paid', 'acct_test_5544',
   'voucher_200', 2000, now() - interval '1 hour', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000125544', '00000000-0000-4000-8000-0000000a5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'paid', 'acct_test_5544',
   'voucher_200', 2000, now() - interval '2 days', now() - interval '2 days'),
  ('00000000-0000-4000-8000-000000135544', '00000000-0000-4000-8000-0000000b5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'paid', 'acct_test_5544',
   'voucher_200', 2000, now() - interval '3 days', now() - interval '3 days');
update public.wallet_purchases set dispute_status = 'needs_response', disputed_at = now()
 where id = '00000000-0000-4000-8000-000000135544';
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
values
  ('00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544', 'voucher', 20000, 'mxn',
   '00000000-0000-4000-8000-000000115544', false, now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544', 'bonus', 2000, 'mxn',
   '00000000-0000-4000-8000-000000115544', false, now() + interval '2 hours'),
  ('00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544', 'voucher', 20000, 'mxn',
   '00000000-0000-4000-8000-000000125544', false, now() - interval '2 days'),
  ('00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544', 'bonus', 2000, 'mxn',
   '00000000-0000-4000-8000-000000125544', false, now() - interval '45 hours');

select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000115544'),
  'paid/paid_bonus_pending',
  'Monitor voucher: paid with the bonus on hold reads Paid, bonus pending; the stored status stays');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000125544'),
  'paid/completed',
  'Monitor voucher: paid and the bonus landed reads Completed');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000135544'),
  'paid/disputed',
  'Monitor voucher: an open dispute reads Disputed');

-- MESITA-5643. Three more of Ana's purchases: one the bank ruled against
-- whose reversal was never written (still stored paid, its bonus still
-- ahead), one refunded in part that the bank is now deciding on, and one
-- refunded in part with no dispute.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, refunded_cents, paid_at, created_at)
values
  ('00000000-0000-4000-8000-000000145544', '00000000-0000-4000-8000-0000000b5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'paid', 'acct_test_5544',
   'voucher_200', 2000, 0, now() - interval '1 hour', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000155544', '00000000-0000-4000-8000-0000000b5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'needs_review', 'acct_test_5544',
   'voucher_200', 2000, 5000, now() - interval '4 days', now() - interval '4 days'),
  ('00000000-0000-4000-8000-000000165544', '00000000-0000-4000-8000-0000000b5544',
   '00000000-0000-4000-8000-000000015544', 20000, 'mxn', 'partly_refunded', 'acct_test_5544',
   'voucher_200', 2000, 5000, now() - interval '5 days', now() - interval '5 days');
update public.wallet_purchases set dispute_status = 'lost', disputed_at = now()
 where id = '00000000-0000-4000-8000-000000145544';
update public.wallet_purchases set dispute_status = 'under_review', disputed_at = now()
 where id = '00000000-0000-4000-8000-000000155544';
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
values
  ('00000000-0000-4000-8000-0000000b5544', '00000000-0000-4000-8000-000000015544', 'voucher', 20000, 'mxn',
   '00000000-0000-4000-8000-000000145544', false, now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000b5544', '00000000-0000-4000-8000-000000015544', 'bonus', 2000, 'mxn',
   '00000000-0000-4000-8000-000000145544', false, now() + interval '2 hours');

select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000145544'),
  'paid/disputed',
  'Monitor voucher: a lost dispute on a purchase still stored paid reads Disputed, not Paid, bonus pending');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000155544'),
  'needs_review/disputed',
  'Monitor voucher: a part refund the bank is deciding on reads Disputed');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status') || '/'
          || (r -> 'payload' ->> 'refunded_cents') || ' of ' || (r -> 'payload' ->> 'amount_cents')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'vouchers') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000165544'),
  'partly_refunded/refunded/5000 of 20000',
  'Monitor voucher: a part refund reads Refunded and carries the part, 5000 of 20000');

-- Visits: Maria's paid bill, the bill her waiter cancelled, and Ana's that
-- ran out of time.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                              held_at, paid_at, ended_by)
values
  ('00000000-0000-4000-8000-000000215544', '00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544',
   false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '3 hours', now() - interval '3 hours',
   'cash', 0, 15000, 0, now() - interval '3 hours', now() - interval '3 hours', null),
  ('00000000-0000-4000-8000-000000225544', '00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-000000015544',
   false, 'mxn', 'cancelled', 1, 9000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '5 hours', now() - interval '5 hours',
   null, null, null, null, null, null, 'waiter'),
  ('00000000-0000-4000-8000-000000235544', '00000000-0000-4000-8000-0000000b5544', '00000000-0000-4000-8000-000000015544',
   false, 'mxn', 'expired', 1, 7000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '6 hours', now() - interval '6 hours',
   null, null, null, null, null, null, null);

select is(
  (select array_agg(t.status || '/' || t.ticket_status)
     from public.place_visit_rows('00000000-0000-4000-8000-000000015544', false) t),
  array['paid/completed'],
  'place_visit_rows: a visit is a paid bill, and its catalog status is Completed');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status') || '/' || coalesce(r -> 'payload' ->> 'cancel_reason', 'none')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'visits') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000215544'),
  'paid/completed/none',
  'Monitor visit: a paid bill reads Completed, with no reason');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status') || '/' || (r -> 'payload' ->> 'cancel_reason')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'visits') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000225544'),
  'not_paid/cancelled/waiter_cancelled',
  'Monitor visit: a bill the waiter cancelled reads Cancelled and carries its reason');
select is(
  (select r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status') || '/' || (r -> 'payload' ->> 'cancel_reason')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'visits') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000235544'),
  'not_paid/cancelled/timed_out',
  'Monitor visit: a bill that ran out of time reads Cancelled, timed out');

-- Gifts: one of each stored status.
insert into public.wallet_gifts (id, sender_id, recipient_id, place_id, amount_cents, currency, livemode, token_hash,
                                 status, request_id, claimed_at, taken_back_at)
values
  ('00000000-0000-4000-8000-000000315544', '00000000-0000-4000-8000-0000000a5544', null,
   '00000000-0000-4000-8000-000000015544', 5000, 'mxn', false, repeat('1', 64), 'open',
   '00000000-0000-4000-8000-000000415544', null, null),
  ('00000000-0000-4000-8000-000000325544', '00000000-0000-4000-8000-0000000a5544', '00000000-0000-4000-8000-0000000b5544',
   '00000000-0000-4000-8000-000000015544', 5000, 'mxn', false, repeat('2', 64), 'claimed',
   '00000000-0000-4000-8000-000000425544', now(), null),
  ('00000000-0000-4000-8000-000000335544', '00000000-0000-4000-8000-0000000a5544', null,
   '00000000-0000-4000-8000-000000015544', 5000, 'mxn', false, repeat('3', 64), 'taken_back',
   '00000000-0000-4000-8000-000000435544', null, now());

select is(
  (select array_agg(r -> 'payload' ->> 'status' || '/' || (r -> 'payload' ->> 'ticket_status') order by r ->> 'id')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000015544', false, 'gifts') -> 'rows') r),
  array['open/sent', 'claimed/received', 'taken_back/taken_back'],
  'Monitor gift: every stored status reads its catalog status; the stored status stays');

select * from finish();
rollback;
