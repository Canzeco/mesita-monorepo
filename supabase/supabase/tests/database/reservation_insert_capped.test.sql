-- MESITA-4139 — reservation_insert_capped holds the guest lock across the
-- monthly count, the one-live-ticket check and the insert.

begin;

create extension if not exists pgtap with schema public;

select plan(12);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a4139');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a4139');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014139', 'mesita-4139-probe-one', 'active', 'generating', 'MXN', 'Cap Probe One'),
  ('00000000-0000-4000-8000-000000024139', 'mesita-4139-probe-two', 'active', 'generating', 'MXN', 'Cap Probe Two');
update public.place_google set google_name = 'Cap Probe One' where place_id = '00000000-0000-4000-8000-000000014139';
update public.place_google set google_name = 'Cap Probe Two' where place_id = '00000000-0000-4000-8000-000000024139';

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000014139',
    '41390001',
    now() + interval '2 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    '00000000-0000-4000-8000-0000000c4139',
    30, 'any',
    now() - interval '1 day',
    3,
    now() - interval '4 hours'
  )->>'ok')::boolean,
  true,
  'the first ticket in the month inserts'
);

select is(
  public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000014139',
    '41390002',
    now() + interval '3 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    3,
    now() - interval '4 hours'
  )->>'code',
  'already_reserved',
  'a second live ticket at the same place is refused'
);

select is(
  (select count(*) from public.reservations
    where consumer_id = '00000000-0000-4000-8000-0000000a4139'),
  1::bigint,
  'the refused ticket wrote no row'
);

select is(
  public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000024139',
    '41390003',
    now() + interval '3 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    1,
    now() - interval '4 hours'
  )->>'code',
  'reservation_limit_reached',
  'the cap is counted inside the same call as the insert'
);

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000014139',
    '41390004',
    now() + interval '4 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    '00000000-0000-4000-8000-0000000c4139',
    30, 'any',
    now() - interval '1 day',
    3,
    now() - interval '4 hours'
  )->>'replay')::boolean,
  true,
  'the same request id returns the ticket it already made'
);

-- A meal that already passed does not count as the live ticket.
update public.reservations
  set reserved_at = now() - interval '2 days'
  where reference_code = '41390001';

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000014139',
    '41390005',
    now() + interval '2 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    null,
    now() - interval '4 hours'
  )->>'ok')::boolean,
  true,
  'a passed ticket does not block the next one, and a null cap does not count'
);

select is(
  public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a4139',
    '00000000-0000-4000-8000-000000024139',
    '41390001',
    now() + interval '5 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    null,
    now() - interval '4 hours'
  )->>'code',
  'reference_taken',
  'a reference code already in use is handed back to the caller to redraw'
);

-- MESITA-5921 — a booking made in test mode is stored as a test, and the
-- cap does not count it. A fresh guest, cap 1.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5921');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5921');

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a5921',
    '00000000-0000-4000-8000-000000014139',
    '59210001',
    now() + interval '2 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    1,
    now() - interval '4 hours',
    true
  )->>'ok')::boolean,
  true,
  'a test booking inserts'
);

select is(
  (select is_test from public.reservations where reference_code = '59210001'),
  true,
  'a booking made with test mode on is stored is_test = true'
);

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a5921',
    '00000000-0000-4000-8000-000000024139',
    '59210002',
    now() + interval '2 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    1,
    now() - interval '4 hours',
    false
  )->>'ok')::boolean,
  true,
  'the test booking is not counted: a cap of 1 still takes a real one'
);

select is(
  (select is_test from public.reservations where reference_code = '59210002'),
  false,
  'a booking made with test mode off is stored is_test = false'
);

select is(
  (select is_test from public.reservations where reference_code = '41390001'),
  false,
  'a caller that sends no p_is_test books a real reservation'
);

select * from finish();
rollback;
