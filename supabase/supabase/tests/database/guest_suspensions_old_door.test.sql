-- MESITA-6596 — the old consumer-web-* functions still refuse a suspended guest.
--
-- Their frozen refuseSuspended reads guest_suspensions. If the name is gone
-- the read errors, the error is only logged, and the guest is let through.
-- The view is read-only and only the functions' service_role may read it.

begin;

create extension if not exists pgtap with schema public;

select plan(5);

select has_view('public', 'guest_suspensions', 'the old door still has guest_suspensions to read');

select ok(
  (select coalesce('security_invoker=true' = any(reloptions), false)
     from pg_class where oid = 'public.guest_suspensions'::regclass),
  'the view reads consumer_suspensions with the caller''s rights, never its owner''s'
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

-- The deployed old-door query, as the functions run it, finds an active suspension.
insert into auth.users (id) values ('00000000-0000-4000-8000-000000006596');
insert into public.consumers (id) values ('00000000-0000-4000-8000-000000006596') on conflict do nothing;
insert into public.consumer_suspensions (consumer_id, closures) values ('00000000-0000-4000-8000-000000006596', 5);

set local role service_role;
select is(
  (select count(*)::int from public.guest_suspensions
    where consumer_id = '00000000-0000-4000-8000-000000006596' and reinstated_at is null),
  1,
  'a suspended guest is found through the old name, so the old functions refuse them'
);
reset role;

select * from finish();
rollback;
