-- MESITA-6190 — the Social feed pages on a tuple cursor: two events that share
-- a timestamp are both reached, one page at a time, never skipped or repeated.

begin;

create extension if not exists pgtap with schema public;

select plan(3);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6190'), ('00000000-0000-4000-8000-0000000b6190'),
  ('00000000-0000-4000-8000-0000000c6190');
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-0000000a6190', 'Ana', 1990),
  ('00000000-0000-4000-8000-0000000b6190', 'Beto', 1985),
  ('00000000-0000-4000-8000-0000000c6190', 'Cata', 1992);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006190', 'mesita-6190-probe', 'active', 'generating', 'MXN', 'Cursor Probe');

insert into public.place_activity (consumer_id, place_id, kind, created_at) values
  ('00000000-0000-4000-8000-0000000a6190', '00000000-0000-4000-8000-000000006190', 'saved', '2026-12-01 10:00:00+00'),
  ('00000000-0000-4000-8000-0000000b6190', '00000000-0000-4000-8000-000000006190', 'saved', '2026-12-01 10:00:00+00'),
  ('00000000-0000-4000-8000-0000000c6190', '00000000-0000-4000-8000-000000006190', 'saved', '2026-12-01 10:00:00+00');

create temp table page1 as
  select * from public.place_activity_feed(1, null, '00000000-0000-4000-8000-000000006190');
create temp table page2 as
  select f.* from page1 p,
    lateral public.place_activity_feed(1, p.created_at, '00000000-0000-4000-8000-000000006190',
                                       p.consumer_id, p.place_id, p.kind) f;
create temp table page3 as
  select f.* from page2 p,
    lateral public.place_activity_feed(1, p.created_at, '00000000-0000-4000-8000-000000006190',
                                       p.consumer_id, p.place_id, p.kind) f;

select is(
  (select count(distinct consumer_id)::int from (
     select consumer_id from page1 union all select consumer_id from page2 union all select consumer_id from page3
   ) s),
  3,
  'three events with one timestamp come back one per page, none skipped or repeated'
);
select is(
  (select count(*)::int from public.place_activity_feed(
     1, '2026-12-01 10:00:00+00', '00000000-0000-4000-8000-000000006190')),
  0,
  'with a time alone the cursor is strictly older, as before'
);
select ok(
  not has_function_privilege('anon', 'public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text)', 'execute')
    and has_function_privilege('service_role', 'public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text)', 'execute'),
  'service_role only'
);

select * from finish();
rollback;
