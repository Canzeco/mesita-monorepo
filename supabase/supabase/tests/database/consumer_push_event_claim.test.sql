-- MESITA-5723 — the one push claim, for every event type. Same rule as the
-- reservation-only claim it supersedes (consumer_push_send_claim.test.sql):
-- true for the caller that may send; false when the row was sent, is being
-- sent, has used its three tries, or does not exist. A send now names its
-- event type and subject; a row written before (reservation and outcome only)
-- is still recognised by its notification, so nothing is pushed twice after
-- the deploy. The two-callers-at-once case runs for real in
-- consumer_push_send_claim_concurrent.test.sql.
--
-- Ids: subjects 00000000-0000-4000-8002-…5723, notifications
-- 00000000-0000-4000-8012-…5723.

begin;

create extension if not exists pgtap with schema public;

select plan(22);

select ok(
  not has_function_privilege('anon', 'public.consumer_push_event_claim(uuid, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.consumer_push_event_claim(uuid, text, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.consumer_push_event_claim(uuid, text, uuid)', 'EXECUTE'),
  'only the service role takes a try');
select ok(to_regprocedure('public.consumer_push_send_claim(uuid, uuid, text)') is not null,
  'the reservation-only claim stays for the functions deployed before this');
select col_is_null('public', 'consumer_push_sends', 'reservation_id',
  'a send about something else than a reservation has no reservation');
select col_is_null('public', 'consumer_push_sends', 'outcome', 'nor an outcome');

select is(
  array[public.consumer_push_reservation_event('made'),
        public.consumer_push_reservation_event('confirmed'),
        public.consumer_push_reservation_event('declined'),
        public.consumer_push_reservation_event('unreachable'),
        public.consumer_push_reservation_event('unresolved'),
        public.consumer_push_reservation_event('place_cancelled'),
        public.consumer_push_reservation_event('counter_offer'),
        public.consumer_push_reservation_event('change_proposed'),
        public.consumer_push_reservation_event('something new')],
  array['reservation_made', 'reservation_finished', 'reservation_finished', 'reservation_finished',
        'reservation_finished', 'reservation_finished', 'reservation_needs_answer',
        'reservation_needs_answer', 'other'],
  'each reservation outcome answers to its switch');

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5723');
insert into public.consumers (id, first_name, birth_year)
values ('00000000-0000-4000-8000-0000000a5723', 'Ana', 1990);

create function pg_temp.notified(p_id uuid, p_kind text, p_payload jsonb)
returns void language sql as $$
  insert into public.consumer_notifications (id, consumer_id, kind, payload)
  values (p_id, '00000000-0000-4000-8000-0000000a5723', p_kind, p_payload);
$$;

select pg_temp.notified('00000000-0000-4000-8012-000000015723', 'reservation',
  jsonb_build_object('reservation_id', '00000000-0000-4000-8002-000000015723', 'outcome', 'made'));
select pg_temp.notified('00000000-0000-4000-8012-000000025723', 'credit_ready',
  jsonb_build_object('amount_cents', 55000, 'currency', 'mxn'));

-- ━━━ A reservation event ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000015723'::uuid), true,
  'the first caller for a notification takes the try');
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000015723'::uuid), false,
  'a second caller, while the first is sending, takes nothing');
select is(
  (select array[event_type, subject_id::text, attempts::text, coalesce(reservation_id::text, 'none'),
                coalesce(outcome, 'none')]
     from public.consumer_push_sends where notification_id = '00000000-0000-4000-8012-000000015723'),
  array['reservation_made', '00000000-0000-4000-8002-000000015723', '1', 'none', 'none'],
  'the send names its event type and subject, one try, and no reservation columns');

-- ━━━ An event that is not a reservation ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000025723'::uuid,
    'bonus_credited', '00000000-0000-4000-8002-000000025723'::uuid), true,
  'an event about something else than a reservation takes its try through the same claim');
update public.consumer_push_sends set sent_at = now(), claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000025723';
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000025723'::uuid,
    'bonus_credited', '00000000-0000-4000-8002-000000025723'::uuid), false,
  'and once sent it is never claimed again');

-- ━━━ Three tries ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000015723';
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000015723'::uuid), true,
  'a claim given back can be taken again');
update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000015723';
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000015723'::uuid), true,
  'a third time');
update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8012-000000015723';
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000015723'::uuid), false,
  'and not a fourth');

-- ━━━ Nothing to claim ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.consumer_push_event_claim(null, 'reservation_made',
    '00000000-0000-4000-8002-000000015723'::uuid), false, 'no notification, no try');
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000095723'::uuid,
    'reservation_made', '00000000-0000-4000-8002-000000095723'::uuid), false,
  'a notification row that does not exist takes no try');
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-000000015723'::uuid,
    '', '00000000-0000-4000-8002-000000015723'::uuid), false, 'nor a send with no event type');

-- ━━━ Rows written before the migration (MESITA-5723 acceptance) ━━━━━━━━━━━━━━
-- As the reservation-only claim left them: reservation and outcome, no event
-- type, no subject.

select pg_temp.notified('00000000-0000-4000-8012-0000000a5723', 'reservation',
  jsonb_build_object('reservation_id', '00000000-0000-4000-8002-0000000a5723', 'outcome', 'confirmed'));
select pg_temp.notified('00000000-0000-4000-8012-0000000b5723', 'reservation',
  jsonb_build_object('reservation_id', '00000000-0000-4000-8002-0000000b5723', 'outcome', 'declined'));
insert into public.consumer_push_sends (notification_id, reservation_id, outcome, attempts, sent_at, claimed_at) values
  ('00000000-0000-4000-8012-0000000a5723', '00000000-0000-4000-8002-0000000a5723', 'confirmed', 1,
   now() - interval '1 hour', null),
  ('00000000-0000-4000-8012-0000000b5723', '00000000-0000-4000-8002-0000000b5723', 'declined', 1,
   null, null);

select is(public.consumer_push_event_claim('00000000-0000-4000-8012-0000000a5723'::uuid,
    'reservation_finished', '00000000-0000-4000-8002-0000000a5723'::uuid), false,
  'an outcome sent before the migration is not sent again');
select is(
  (select array[attempts::text, coalesce(event_type, 'none'), coalesce(claimed_at::text, 'none')]
     from public.consumer_push_sends where notification_id = '00000000-0000-4000-8012-0000000a5723'),
  array['1', 'none', 'none'], 'and its row is as it was');
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-0000000b5723'::uuid,
    'reservation_finished', '00000000-0000-4000-8002-0000000b5723'::uuid), true,
  'an outcome Expo refused before the migration takes its next try');
select is(
  (select array[attempts::text, event_type, subject_id::text]
     from public.consumer_push_sends where notification_id = '00000000-0000-4000-8012-0000000b5723'),
  array['2', 'reservation_finished', '00000000-0000-4000-8002-0000000b5723'],
  'its second try, and the row now carries its general key');

-- ━━━ The reservation-only claim, until the functions redeploy ━━━━━━━━━━━━━━━━

select pg_temp.notified('00000000-0000-4000-8012-0000000c5723', 'reservation',
  jsonb_build_object('reservation_id', '00000000-0000-4000-8002-0000000c5723', 'outcome', 'counter_offer'));
select is(public.consumer_push_send_claim('00000000-0000-4000-8012-0000000c5723'::uuid,
    '00000000-0000-4000-8002-0000000c5723'::uuid, 'counter_offer'), true,
  'the old claim still takes a try');
select is(public.consumer_push_event_claim('00000000-0000-4000-8012-0000000c5723'::uuid,
    'reservation_needs_answer', '00000000-0000-4000-8002-0000000c5723'::uuid), false,
  'and the new claim sees it: the two senders of one row deliver one push');

select * from finish();

rollback;
