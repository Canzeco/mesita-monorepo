-- MESITA-5851 — the sweep's idle-claim release: bounded, oldest claim first,
-- never a ticket with a call in flight, and no updated_at stamp. And the
-- guard op `at`: the same instant however it is spelled.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5851');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5851');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015851', 'mesita-5851-probe-1', 'active', 'generating', 'MXN', 'Claims Probe 1'),
  ('00000000-0000-4000-8000-000000025851', 'mesita-5851-probe-2', 'active', 'generating', 'MXN', 'Claims Probe 2'),
  ('00000000-0000-4000-8000-000000035851', 'mesita-5851-probe-3', 'active', 'generating', 'MXN', 'Claims Probe 3');

-- Three tickets: 58510001 idle, 58510002 with its booking call on the line,
-- 58510003 idle and the oldest claim. One place each: a guest holds one live
-- reservation per place.
select public.reservation_insert_capped(
  '00000000-0000-4000-8000-0000000a5851', place::uuid, code,
  now() + interval '2 days', 2, null, 'call', 'app', 'Ada', 'Lovelace', null, 30, 'any',
  now() - interval '1 day', null, now() - interval '4 hours')
from (values
  ('58510001', '00000000-0000-4000-8000-000000015851'),
  ('58510002', '00000000-0000-4000-8000-000000025851'),
  ('58510003', '00000000-0000-4000-8000-000000035851')) v(code, place);

select public.reservation_write(
  (select id from public.reservations where reference_code = '58510002'),
  null, '{"attempt": {"status": "running"}}'::jsonb, null, null);

-- The claims, and an updated_at in the past, written without the stamp.
select set_config('mesita.keep_updated_at', 'on', true);
update public.reservations
   set updated_at = '2026-01-01T00:00:00Z',
       claimed_at = case reference_code
         when '58510003' then now() - interval '3 hours'
         else now() - interval '1 hour' end
 where reference_code in ('58510001', '58510002', '58510003');
select set_config('mesita.keep_updated_at', 'off', true);

select is(
  (select array_agg(t.reference_code) from public.reservation_release_idle_claims(
     1, '{"attempt": ["running"], "callback": ["calling", "ringing"], "notice": ["running"], "reminder": ["calling", "ringing"]}'::jsonb) r(id)
   join public.reservations t on t.id = r.id),
  array['58510003'],
  'a limit of one releases the oldest idle claim only'
);

select is(
  (select array_agg(t.reference_code) from public.reservation_release_idle_claims(
     10, '{"attempt": ["running"], "callback": ["calling", "ringing"], "notice": ["running"], "reminder": ["calling", "ringing"]}'::jsonb) r(id)
   join public.reservations t on t.id = r.id),
  array['58510001'],
  'the next call releases the rest, never a ticket with a call on the line'
);

select isnt(
  (select claimed_at from public.reservations where reference_code = '58510002'),
  null,
  'the ticket whose call is on the line keeps its claim'
);

select is(
  (select count(*)::int from public.reservations
    where reference_code in ('58510001', '58510003') and claimed_at is null
      and updated_at = '2026-01-01T00:00:00Z'),
  2,
  'a release does not stamp updated_at'
);

select is(
  current_setting('mesita.keep_updated_at', true),
  'off',
  'the release turns its setting off again'
);

select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58510001'),
    '{"notes": "window seat"}'::jsonb, '{"attempt": {"next_at": "2026-12-05T03:00:00Z"}}'::jsonb, null, null),
  true,
  'an ordinary write lands'
);

select is(
  (select updated_at from public.reservations where reference_code = '58510001'),
  now(),
  'every other write still stamps updated_at'
);

select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58510001'),
    null, '{"attempt": {"note": "same instant"}}'::jsonb, null,
    '[{"t": "attempt", "c": "next_at", "op": "at", "v": "2026-12-04T21:00:00-06:00"}]'::jsonb),
  true,
  'the at guard holds for the same instant spelled another way'
);

select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58510001'),
    null, '{"attempt": {"note": "moved"}}'::jsonb, null,
    '[{"t": "attempt", "c": "next_at", "op": "at", "v": "2026-12-05T03:01:00Z"}]'::jsonb),
  false,
  'the at guard fails once the try was parked again'
);

select * from finish();
rollback;
