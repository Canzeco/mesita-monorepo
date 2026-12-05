-- MESITA-5621 — the one write that takes a try to push a reservation outcome.
-- True for the caller that may send; false when the outcome was sent, is being
-- sent, or has used its three tries. The two-callers-at-once case runs for
-- real in consumer_push_send_claim_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(12);

select ok(
  not has_function_privilege('anon', 'public.consumer_push_send_claim(uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.consumer_push_send_claim(uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.consumer_push_send_claim(uuid, text)', 'EXECUTE')
    and not has_table_privilege('authenticated', 'public.consumer_push_sends', 'SELECT'),
  'only the service role takes a try; client roles neither claim nor read the sends'
);

-- ━━━ The first caller takes the try; the next one, while it is held, does not ━━

select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'confirmed'), true,
  'the first caller for a reservation and outcome takes the try');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'confirmed'), false,
  'a second caller, while the first is sending, takes nothing');
select is(
  (select attempts from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'confirmed'),
  1, 'and uses up no try');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'declined'), true,
  'another outcome of the same reservation is its own send');

-- ━━━ Expo refused it: the sender gives the claim back, and the next try is free ━

update public.consumer_push_sends set claimed_at = null
 where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'confirmed';
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'confirmed'), true,
  'a claim given back can be taken again');
update public.consumer_push_sends set claimed_at = null
 where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'confirmed';
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'confirmed'), true,
  'a third time');
update public.consumer_push_sends set claimed_at = null
 where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'confirmed';
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'confirmed'), false,
  'and not a fourth: three tries per reservation and outcome');
select is(
  (select attempts from public.consumer_push_sends
    where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'confirmed'),
  3, 'the count stops at three');

-- ━━━ Sent is closed for good ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.consumer_push_sends set sent_at = now(), claimed_at = null
 where reservation_id = '00000000-0000-4000-8002-000000005621' and outcome = 'declined';
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000005621', 'declined'), false,
  'an outcome that was sent is never claimed again');

-- ━━━ A sender that died holding the claim ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.consumer_push_sends (reservation_id, outcome, attempts, claimed_at) values
  ('00000000-0000-4000-8002-000000015621', 'confirmed', 1, now() - interval '119 seconds'),
  ('00000000-0000-4000-8002-000000025621', 'confirmed', 1, now() - interval '121 seconds');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000015621', 'confirmed'), false,
  'a claim under two minutes old is still held');
select is(public.consumer_push_send_claim('00000000-0000-4000-8002-000000025621', 'confirmed'), true,
  'a claim over two minutes old is void: the outcome can be offered again');

select * from finish();

rollback;
