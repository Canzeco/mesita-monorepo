-- MESITA-6596, MESITA-7275 — the old consumer-web-* functions still read
-- guest_suspensions on every call. Guests are never suspended any more, so the
-- name stays only as an empty view: the read finds nothing and errors nowhere.
-- The view is read-only and only the functions' service_role may read it.

begin;

create extension if not exists pgtap with schema public;

select plan(5);

select has_view('public', 'guest_suspensions', 'the old door still has guest_suspensions to read');

select ok(
  (select coalesce('security_invoker=true' = any(reloptions), false)
     from pg_class where oid = 'public.guest_suspensions'::regclass),
  'the view runs with the caller''s rights, never its owner''s'
);

select is(
  (select count(*)::int
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) t
    where has_table_privilege(r, 'public.guest_suspensions', t)),
  0,
  'a client can never read or write a guest''s suspension through the old name'
);

select is(
  (select array_agg(t order by t)
     from unnest(array['select', 'insert', 'update', 'delete', 'truncate']) t
    where has_table_privilege('service_role', 'public.guest_suspensions', t)),
  array['select'],
  'the functions may only read the old name, never write through it'
);

-- The deployed old-door query, as the functions run it, finds no one.
set local role service_role;
select is(
  (select count(*)::int from public.guest_suspensions where reinstated_at is null),
  0,
  'the old name is always empty, so the old functions refuse no one'
);
reset role;

select * from finish();
rollback;
