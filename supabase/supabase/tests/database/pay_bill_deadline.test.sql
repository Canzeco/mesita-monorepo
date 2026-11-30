-- MESITA-5236 — the visit ticket has ten minutes and an ✕ on both sides: one
-- clock that nothing moves, one door that ends a ticket (pay_bill_end) for
-- either side, the timer and a silent side; an accepted ticket releases its
-- hold first; nothing confirms past the clock; only the service role calls it.
begin;
create extension if not exists pgtap with schema public;
select plan(38);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5236');
insert into public.place_profiles (id, google_name) values
  ('00000000-0000-4000-8000-000000015236', 'Ticket Place'), ('00000000-0000-4000-8000-000000025236', 'Other Place');
insert into public.places (id, slug, state, content_state, currency) values
  ('00000000-0000-4000-8000-000000015236', 'mesita-5236-a', 'active', 'generating', 'MXN'),
  ('00000000-0000-4000-8000-000000025236', 'mesita-5236-b', 'active', 'generating', 'MXN');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015236', 'acct_test_5236', false, true);
insert into public.place_waiters (id, place_id, name, lookup_hash)
values ('00000000-0000-4000-8000-0000000e5236', '00000000-0000-4000-8000-000000015236', 'W', repeat(md5('w5236'), 2));

-- A new guest with MX$220 of credit (or none) and an opened ticket; p_send
-- sends it too.
create function pg_temp.ticket(p_n integer, p_credit boolean, p_send boolean, p_bill integer default 50000)
returns public.pay_bills language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5236')::uuid;
  pl uuid := '00000000-0000-4000-8000-000000015236';
  h text := repeat(md5('qr5236' || p_n), 2);
  o jsonb;
  b public.pay_bills;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  if p_credit then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
    values (g, g, pl, 20000, 'mxn', 'open', 'acct_test_5236', 'voucher_200', 2000, 1000, 'cs_test_5236_' || p_n);
    perform public.wallet_credit_purchase(g, 'pi_test_5236_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
  perform public.pay_guest_code_set(g, h);
  o := public.pay_bill_open(h, null, pl, 'mxn', false, repeat('d', 64));
  if p_send then
    perform public.pay_bill_send((o->>'bill_id')::uuid, pl, 0, p_bill, 0, repeat('d', 64), 15, now(),
      '00000000-0000-4000-8000-0000000e5236', 'W');
  end if;
  select * into b from public.pay_bills where id = (o->>'bill_id')::uuid;
  return b;
end $$;
create function pg_temp.spendable(b public.pay_bills) returns integer language sql as $$
  select w.spendable_cents::integer from public.wallet_balance(b.consumer_id, b.place_id, 'mxn', false) w; $$;
create function pg_temp.row(p_id uuid) returns public.pay_bills language sql as $$
  select * from public.pay_bills where id = p_id; $$;

create temp table s (k text primary key, b public.pay_bills);
create temp table r (k text primary key, v jsonb);
grant all on s, r to public;

-- ── One clock, never moved ──
insert into s select 'one', pg_temp.ticket(1, false, false);
select is((select (b).deadline_at from s where k = 'one'), now() + interval '10 minutes', 'a ticket has ten minutes from the scan');
select is((select (b).expires_at from s where k = 'one'), now() + interval '10 minutes', 'and expires_at is the same clock');
select is((public.pay_bill_send((select (b).id from s where k = 'one'), '00000000-0000-4000-8000-000000015236', 0, 50000, 0,
  repeat('d', 64), 15, now() + interval '3 minutes', null, null)->>'deadline_at')::timestamptz, now() + interval '10 minutes', 'Send does not move it');
select is((public.pay_bill_decline((select (b).id from s where k = 'one'), (select (b).consumer_id from s where k = 'one'), 1, false,
  now() + interval '4 minutes')->>'outcome'), 'declined', 'the guest declines');
select is((pg_temp.row((select (b).id from s where k = 'one'))).deadline_at, now() + interval '10 minutes', 'Decline does not move it');
select is((public.pay_bill_send((select (b).id from s where k = 'one'), '00000000-0000-4000-8000-000000015236', 1, 40000, 0,
  repeat('d', 64), 15, now() + interval '10 minutes', null, null)->>'code'), 'ended', 'a send past the clock is refused');

-- ── Nothing confirms past the clock ──
insert into s select 'late', pg_temp.ticket(2, true, true, 10000);
select is((public.pay_bill_accept((select (b).id from s where k = 'late'), (select (b).consumer_id from s where k = 'late'), 1,
  repeat('a', 64), 10, now() + interval '10 minutes')->>'code'), 'ended', 'Pay past the clock is refused');
select is((pg_temp.row((select (b).id from s where k = 'late'))).status, 'sent', 'and writes nothing: the ending is the poll''s or the cron''s');
select is((public.pay_bill_receive((select (b).id from s where k = 'late'), '00000000-0000-4000-8000-000000015236', 1, repeat('d', 64), null,
  now() + interval '11 minutes')->>'code'), 'ended', 'Receive past the clock is refused');

-- ── The ✕: either side, any live state, once ──
insert into s select 'x', pg_temp.ticket(3, false, true);
select is((public.pay_bill_end((select (b).id from s where k = 'x'), 'guest', null, gen_random_uuid())->>'code'), 'forbidden', 'another guest never ends it');
select is((public.pay_bill_end((select (b).id from s where k = 'x'), 'waiter', '00000000-0000-4000-8000-000000025236', null)->>'code'), 'forbidden', 'another place never ends it');
select is((public.pay_bill_end((select (b).id from s where k = 'x'), 'guest', null, (select (b).consumer_id from s where k = 'x'))->>'outcome'), 'ended', 'the guest''s ✕ ends a sent ticket');
select is((select status || ':' || ended_by from public.pay_bills where id = (select (b).id from s where k = 'x')), 'cancelled:guest', 'for both sides, saying who');
select is((public.pay_bill_end((select (b).id from s where k = 'x'), 'waiter', '00000000-0000-4000-8000-000000015236', null)->>'outcome'), 'already', 'a second ✕ reads the first');
select is((public.pay_bill_end((select (b).id from s where k = 'x'), 'waiter', '00000000-0000-4000-8000-000000015236', null)->>'ended_by'), 'guest', 'and keeps who ended it');

insert into s select 'w', pg_temp.ticket(4, false, false);
select is((public.pay_bill_end((select (b).id from s where k = 'w'), 'waiter', '00000000-0000-4000-8000-000000015236', null)->>'outcome'), 'ended', 'the waiter''s ✕ ends a ticket before Send');
select is((pg_temp.row((select (b).id from s where k = 'w'))).ended_by, 'waiter', 'as the waiter');

insert into s select 't', pg_temp.ticket(5, false, true);
select is((public.pay_bill_end((select (b).id from s where k = 't'), 'timer', '00000000-0000-4000-8000-000000015236', null)->>'code'), 'live', 'the timer waits for the clock');
select is((public.pay_bill_end((select (b).id from s where k = 't'), 'timer', '00000000-0000-4000-8000-000000015236', null,
  now() + interval '10 minutes')->>'outcome'), 'ended', 'then ends it');
select is((pg_temp.row((select (b).id from s where k = 't'))).ended_by, 'timer', 'as the timer');

-- ── After the waiter's Receive the cash taken is still said ──
insert into s select 'rc', pg_temp.ticket(6, false, true);
select is((public.pay_bill_receive((select (b).id from s where k = 'rc'), '00000000-0000-4000-8000-000000015236', 1, repeat('d', 64), null)->>'outcome'), 'ready', 'the waiter taps Receive first');
select is((public.pay_bill_end((select (b).id from s where k = 'rc'), 'guest', null, (select (b).consumer_id from s where k = 'rc'))->>'outcome'), 'ended', 'the guest''s ✕ still ends it');
select is((select coalesce(received_version, -1)::text || ':' || took_cents from public.pay_bills where id = (select (b).id from s where k = 'rc')),
  '-1:50000', 'Receive is cleared, what was taken is kept for "give it back"');

-- ── An accepted ticket releases its hold first ──
insert into s select 'a', pg_temp.ticket(7, true, true, 10000);
insert into r select 'acc', public.pay_bill_accept((select (b).id from s where k = 'a'), (select (b).consumer_id from s where k = 'a'), 1, repeat('a', 63) || '7');
select is((select expires_at from public.guest_pay_attempts where id = (select (v->>'attempt_id')::uuid from r where k = 'acc')),
  now() + interval '10 minutes', 'the hold dies with the ticket');
insert into r select 'end1', public.pay_bill_end((select (b).id from s where k = 'a'), 'waiter', '00000000-0000-4000-8000-000000015236', null);
select is((select v->>'outcome' from r where k = 'end1'), 'release', 'an accepted ticket asks for its hold to be released first');
select is((public.pay_guest_claim_end((select (v->>'attempt_id')::uuid from r where k = 'acc'), 'rejected', null, '00000000-0000-4000-8000-000000015236')->>'outcome')
  || (public.pay_guest_finish_release((select (v->>'attempt_id')::uuid from r where k = 'acc'), 'rejected')->>'outcome'), 'claimedreleased', 'the hold is released');
select is((public.pay_bill_end((select (b).id from s where k = 'a'), 'waiter', '00000000-0000-4000-8000-000000015236', null)->>'outcome'), 'ended', 'then who ended it is written');
select is((select status || ':' || ended_by from public.pay_bills where id = (select (b).id from s where k = 'a')), 'accepted:waiter', 'the row stays accepted, tied to its attempt');
select is((public.pay_bill_receive((select (b).id from s where k = 'a'), '00000000-0000-4000-8000-000000015236', 1, repeat('d', 64), null)->>'code'), 'ended', 'Receive on an ended ticket confirms nothing');

-- ── Who is still there ──
insert into s select 'seen', pg_temp.ticket(8, false, false);
select is((public.pay_bill_seen((select (b).id from s where k = 'seen'), 'waiter', 60, now() + interval '2 minutes')->>'left'), null::text,
  'before Send a silent guest never ends the ticket');
select is((public.pay_bill_seen((select (b).id from s where k = 'seen'), 'guest', 60, now() + interval '3 minutes 30 seconds')->>'left'), 'waiter',
  'a silent waiter does');
select is((public.pay_bill_seen((select (b).id from s where k = 'seen'), 'guest', 60, now() + interval '10 minutes')->>'deadline_passed'), 'true',
  'the poll learns the clock ran out');

-- MESITA-5271: the guest's silence counts from Send, not from a poll made
-- while the waiter typed.
insert into s select 'turn', pg_temp.ticket(9, false, false);
select public.pay_bill_seen((select (b).id from s where k = 'turn'), 'guest', 60, now());
select public.pay_bill_send((select (b).id from s where k = 'turn'), '00000000-0000-4000-8000-000000015236', 0, 50000, 0,
  repeat('d', 64), 15, now() + interval '4 minutes', '00000000-0000-4000-8000-0000000e5236', 'W');
select is((public.pay_bill_seen((select (b).id from s where k = 'turn'), 'waiter', 180, now() + interval '4 minutes 10 seconds')->>'left'), null::text,
  'a guest who locked the phone while the waiter typed is not gone at Send');
select is((public.pay_bill_seen((select (b).id from s where k = 'turn'), 'waiter', 180, now() + interval '7 minutes 30 seconds')->>'left'), 'guest',
  'three silent minutes after Send end it');

-- MESITA-5290: the ten minutes run from the scan, not from the code.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000005e5236');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000005e5236', 'Guest');
select public.pay_guest_code_set('00000000-0000-4000-8000-0000005e5236', repeat(md5('scan5290'), 2));
select is((public.pay_guest_draft_set(repeat(md5('scan5290'), 2), 0, 0, 'code', now() - interval '10 seconds')->>'deadline_at')::timestamptz,
  now() - interval '10 seconds' + interval '10 minutes', 'the scan starts the clock');
select is((public.pay_guest_draft_set(repeat(md5('scan5290'), 2), 0, 0, 'code', now() - interval '2 seconds')->>'deadline_at')::timestamptz,
  now() - interval '10 seconds' + interval '10 minutes', 'a heartbeat keeps it');
-- Opened in its own statement: a query cannot see rows its own function call inserts.
insert into r select 'scan', public.pay_bill_open(repeat(md5('scan5290'), 2), null,
  '00000000-0000-4000-8000-000000015236', 'mxn', false, repeat('d', 64));
select is((select deadline_at from public.pay_bills where id = (select (v->>'bill_id')::uuid from r where k = 'scan')),
  now() - interval '10 seconds' + interval '10 minutes', 'the code opens a ticket on the scan''s clock');

-- ── Only the service role ends a ticket ──
select ok(not has_function_privilege('anon', 'public.pay_bill_end(uuid, text, uuid, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_end(uuid, text, uuid, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_seen(uuid, text, integer, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_open(text, uuid, uuid, text, boolean, text, timestamptz)', 'execute'),
  'no client role calls the ticket functions');

select * from finish();
rollback;
