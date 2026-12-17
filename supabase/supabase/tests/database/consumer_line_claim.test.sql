-- MESITA-7191: the tables booked by phone go to the person who proves the
-- number, only theirs, and no client can ask for them.
begin;
create extension if not exists pgtap with schema public;
select plan(8);

insert into auth.users (id, email) values
  ('71910000-0000-4000-8000-000000000001', 'line-a@line.mesita.invalid'),
  ('71910000-0000-4000-8000-000000000002', 'line-b@line.mesita.invalid'),
  ('71910000-0000-4000-8000-000000000003', 'person@example.test');
insert into public.consumers (id, phone, line_phone) values
  ('71910000-0000-4000-8000-000000000001', null, '+528100000001'),
  ('71910000-0000-4000-8000-000000000002', null, '+528100000002'),
  -- The real owner saves the same number: the line account is not in the way.
  ('71910000-0000-4000-8000-000000000003', '+528100000001', null);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('71910000-0000-4000-8000-0000000000a1', 'mesita-7191-probe', 'active', 'generating', 'MXN', 'Line Probe');
update public.place_google set google_name = 'Line Probe' where place_id = '71910000-0000-4000-8000-0000000000a1';
select public.reservation_insert_capped(
  '71910000-0000-4000-8000-000000000001', '71910000-0000-4000-8000-0000000000a1', '71910001',
  now() + interval '2 days', 2, null, 'call', 'call', 'Ada', 'Lovelace', null, 30, 'any',
  now() - interval '1 day', 3, now() - interval '4 hours');
select public.reservation_insert_capped(
  '71910000-0000-4000-8000-000000000002', '71910000-0000-4000-8000-0000000000a1', '71910002',
  now() + interval '2 days', 2, null, 'call', 'call', 'Grace', 'Hopper', null, 30, 'any',
  now() - interval '1 day', 3, now() - interval '4 hours');

select throws_ok(
  $$update public.consumers set line_phone = '+528100000001' where id = '71910000-0000-4000-8000-000000000003'$$,
  '23505', null, 'one number, one line account');
select is(public.consumer_line_claim('71910000-0000-4000-8000-000000000003', '+528199999999'), 0, 'another number claims nothing');
select is(public.consumer_line_claim('71910000-0000-4000-8000-000000000003', '+528100000001'), 1, 'the proved number moves its table');
select is(
  (select consumer_id from public.reservations where reference_code = '71910001'),
  '71910000-0000-4000-8000-000000000003'::uuid, 'the table is the person''s');
select is(
  (select consumer_id from public.reservations where reference_code = '71910002'),
  '71910000-0000-4000-8000-000000000002'::uuid, 'another number''s table stays');
select is((select count(*)::int from public.consumers where line_phone = '+528100000001'), 0, 'the line account is gone');
select is(public.consumer_line_claim('71910000-0000-4000-8000-000000000003', '+528100000001'), 0, 'again moves nothing');
select ok(
  not has_function_privilege('authenticated', 'public.consumer_line_claim(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.consumer_line_claim(uuid, text)', 'execute'),
  'no client role may claim');

select * from finish();
rollback;
