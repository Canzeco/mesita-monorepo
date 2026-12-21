-- MESITA-6596, MESITA-7614 — the old consumer-web-* functions still read
-- guest_suspensions on every call, so the name stays. No guest is ever
-- suspended (MESITA-7275), so the view is always empty and nobody is refused.
-- Only the functions' service_role may read it.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

select has_view('public', 'guest_suspensions', 'the old door still has guest_suspensions to read');

select hasnt_table('public', 'consumer_suspensions', 'the suspensions table is gone');

select hasnt_table('public', 'consumer_bill_closures', 'the bill closures table is gone');

select is(
  (select count(*)::int
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) t
    where has_table_privilege(r, 'public.guest_suspensions', t)),
  0,
  'a client can never read or write through the old name'
);

select is(
  (select array_agg(t order by t)
     from unnest(array['select', 'insert', 'update', 'delete', 'truncate']) t
    where has_table_privilege('service_role', 'public.guest_suspensions', t)),
  array['select'],
  'the functions may only read the old name, never write through it'
);

-- The deployed old-door query, as the functions run it, finds nobody.
set local role service_role;
select is(
  (select count(*)::int from public.guest_suspensions where reinstated_at is null),
  0,
  'the old name is always empty, so the old functions refuse no guest'
);
reset role;

select * from finish();
rollback;
