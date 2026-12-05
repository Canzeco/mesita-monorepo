-- MESITA-5621, MESITA-5638 — the one write that takes a try to push one
-- Me › Notifications row about a reservation. True for the caller that may
-- send; false when the row was sent, is being sent, or has used its three
-- tries. The send is keyed by the notification (MESITA-5638): two
-- counter-offers on one reservation are two sends. The two-callers-at-once
-- case runs for real in consumer_push_send_claim_concurrent.test.sql.
--
-- Ids: reservations 00000000-0000-4000-8002-…5638, notifications
-- 00000000-0000-4000-8012-…5638.

begin;

create extension if not exists pgtap with schema public;

select plan(34);

select ok(
  not has_function_privilege('anon', 'public.consumer_push_send_claim(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.consumer_push_send_claim(uuid, uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.consumer_push_send_claim(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.consumer_push_send_claim(uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.consumer_push_send_claim(uuid, text)', 'EXECUTE')
    and not has_table_privilege('authenticated', 'public.consumer_push_sends', 'SELECT'),
  'only the service role takes a try; client roles neither claim nor read the sends'
);
select col_is_pk('public', 'consumer_push_sends', 'id',
  'a send is no longer one per reservation and outcome: its own id is the primary key');
select ok(
  exists (
    select 1 from pg_index i
      join pg_class c on c.oid = i.indexrelid
     where i.indrelid = 'public.consumer_push_sends'::regclass
       and c.relname = 'consumer_push_sends_notification_key'
       and i.indisunique and i.indpred is null),
  'and there is one send per notification row');

-- ━━━ The first caller takes the try; the next one, while it is held, does not ━━

select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000015638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), true,
  'the first caller for a notification takes the try');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000015638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), false,
  'a second caller, while the first is sending, takes nothing');
select is(
  (select attempts from public.consumer_push_sends
    where notification_id = '00000000-0000-4000-8012-000000015638'),
  1, 'and uses up no try');

-- ━━━ Two counter-offers on one reservation are two sends ━━━━━━━━━━━━━━━━━━━━━━

select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000025638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), true,
  'a second notification with the same outcome on the same reservation is its own send');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000025638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), false,
  'taken once');
update public.consumer_push_sends set sent_at = now(), claimed_at = null
 where notification_id in ('00000000-0000-4000-8012-000000015638', '00000000-0000-4000-8012-000000025638');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000015638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), false,
  'the first, once sent, is never claimed again');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000025638', '00000000-0000-4000-8002-000000005638', 'counter_offer'), false,
  'nor the second');
select is(
  (select count(*)::integer from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-000000005638' and outcome = 'counter_offer'
      and sent_at is not null and attempts = 1),
  2, 'two pushes for the two offers, each sent once');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000035638', '00000000-0000-4000-8002-000000005638', 'confirmed'), true,
  'another outcome of the same reservation is its own send too');

-- ━━━ Expo refused it: the sender gives the claim back, and the next try is free ━

update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000035638';
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000035638', '00000000-0000-4000-8002-000000005638', 'confirmed'), true,
  'a claim given back can be taken again');
update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000035638';
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000035638', '00000000-0000-4000-8002-000000005638', 'confirmed'), true,
  'a third time');
update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000035638';
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000035638', '00000000-0000-4000-8002-000000005638', 'confirmed'), false,
  'and not a fourth: three tries per notification');
select is(
  (select attempts from public.consumer_push_sends
    where notification_id = '00000000-0000-4000-8012-000000035638'),
  3, 'the count stops at three');

-- ━━━ A sender that died holding the claim ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.consumer_push_sends (notification_id, reservation_id, outcome, attempts, claimed_at) values
  ('00000000-0000-4000-8012-000000045638', '00000000-0000-4000-8002-000000015638', 'confirmed', 1,
   now() - interval '119 seconds'),
  ('00000000-0000-4000-8012-000000055638', '00000000-0000-4000-8002-000000025638', 'confirmed', 1,
   now() - interval '121 seconds');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000045638', '00000000-0000-4000-8002-000000015638', 'confirmed'), false,
  'a claim under two minutes old is still held');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-000000055638', '00000000-0000-4000-8002-000000025638', 'confirmed'), true,
  'a claim over two minutes old is void: the row can be offered again');

select is(public.consumer_push_send_claim(null, '00000000-0000-4000-8002-000000025638', 'confirmed'), false,
  'no notification, no try');

-- ━━━ Rows from before the send was keyed by notification ━━━━━━━━━━━━━━━━━━━━━━
-- They hold reservation_id and outcome only. An outcome sent before the
-- migration is not sent again; a notification written after that send is new.

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5638');
insert into public.consumers (id, first_name, birth_year)
values ('00000000-0000-4000-8000-0000000a5638', 'Ana', 1990);

create function pg_temp.notified(p_id uuid, p_reservation uuid, p_outcome text, p_ago interval)
returns void language sql as $$
  insert into public.consumer_notifications (id, consumer_id, kind, payload, created_at)
  values (p_id, '00000000-0000-4000-8000-0000000a5638', 'reservation',
          jsonb_build_object('reservation_id', p_reservation, 'outcome', p_outcome), now() - p_ago);
$$;

-- a. Sent an hour ago; its notification was written two hours ago.
insert into public.consumer_push_sends (reservation_id, outcome, attempts, sent_at)
values ('00000000-0000-4000-8002-0000000a5638', 'confirmed', 1, now() - interval '1 hour');
select pg_temp.notified('00000000-0000-4000-8012-0000000a5638', '00000000-0000-4000-8002-0000000a5638',
  'confirmed', interval '2 hours');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000000a5638', '00000000-0000-4000-8002-0000000a5638', 'confirmed'), false,
  'an outcome sent before the migration is not sent again');
select is(
  (select array_agg(notification_id::text) from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-0000000a5638'),
  array['00000000-0000-4000-8012-0000000a5638'],
  'its row is now that notification''s send, and no second row was written');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000000a5638', '00000000-0000-4000-8002-0000000a5638', 'confirmed'), false,
  'asked again, the same answer');

-- b. A first counter-offer sent an hour ago, a second written half an hour ago.
insert into public.consumer_push_sends (reservation_id, outcome, attempts, sent_at)
values ('00000000-0000-4000-8002-0000000b5638', 'counter_offer', 1, now() - interval '1 hour');
select pg_temp.notified('00000000-0000-4000-8012-0000001b5638', '00000000-0000-4000-8002-0000000b5638',
  'counter_offer', interval '2 hours');
select pg_temp.notified('00000000-0000-4000-8012-0000002b5638', '00000000-0000-4000-8002-0000000b5638',
  'counter_offer', interval '30 minutes');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000002b5638', '00000000-0000-4000-8002-0000000b5638', 'counter_offer'), true,
  'a second counter-offer, written after the first was sent, is pushed');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000001b5638', '00000000-0000-4000-8002-0000000b5638', 'counter_offer'), false,
  'and the first is not pushed again');
select is(
  (select count(*)::integer from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-0000000b5638' and notification_id is not null),
  2, 'each has its own row');

-- c. Refused three times and given back before the migration.
insert into public.consumer_push_sends (reservation_id, outcome, attempts)
values ('00000000-0000-4000-8002-0000000c5638', 'declined', 3);
select pg_temp.notified('00000000-0000-4000-8012-0000000c5638', '00000000-0000-4000-8002-0000000c5638',
  'declined', interval '2 hours');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000000c5638', '00000000-0000-4000-8002-0000000c5638', 'declined'), true,
  'an outcome that never got through starts again with its notification''s own tries');
select is(
  (select attempts from public.consumer_push_sends
    where notification_id = '00000000-0000-4000-8012-0000000c5638'),
  1, 'the first of three');

-- d. A sender from before the migration holds the claim right now.
insert into public.consumer_push_sends (reservation_id, outcome, attempts, claimed_at)
values ('00000000-0000-4000-8002-0000000d5638', 'confirmed', 1, now() - interval '30 seconds');
select pg_temp.notified('00000000-0000-4000-8012-0000000d5638', '00000000-0000-4000-8002-0000000d5638',
  'confirmed', interval '1 minute');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000000d5638', '00000000-0000-4000-8002-0000000d5638', 'confirmed'), false,
  'a send in flight under the old key is not sent a second time under the new one');
select is(
  (select count(*)::integer from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-0000000d5638'),
  1, 'one row, the one in flight');

-- ━━━ The claim per reservation and outcome, for functions deployed before this ━

select is(public.consumer_push_send_claim('00000000-0000-4000-8002-0000000e5638', 'confirmed'), true,
  'the old claim still takes a try');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-0000000e5638', 'confirmed'), false,
  'once');
select is(
  (select count(*)::integer from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-0000000e5638' and notification_id is null and attempts = 1),
  1, 'on a row no notification holds yet');
-- The old sender wrote it down by reservation and outcome.
update public.consumer_push_sends set sent_at = now(), claimed_at = null
 where reservation_id = '00000000-0000-4000-8002-0000000e5638' and outcome = 'confirmed';
select pg_temp.notified('00000000-0000-4000-8012-0000000e5638', '00000000-0000-4000-8002-0000000e5638',
  'confirmed', interval '1 minute');
select is(public.consumer_push_send_claim(
    '00000000-0000-4000-8012-0000000e5638', '00000000-0000-4000-8002-0000000e5638', 'confirmed'), false,
  'and what it sent is not sent again by the new claim');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-0000000e5638', 'declined'), true,
  'another outcome is still its own try under the old claim');

select * from finish();

rollback;
