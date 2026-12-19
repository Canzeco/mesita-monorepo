-- MESITA-7443 — organizations: nobody gains a place the owner did not confirm,
-- one person is the same on every place, and a place that changes hands leaves.

begin;

create extension if not exists pgtap with schema public;

select plan(20);

-- Ana (a) owns places 1 and 2 (and later 3); Beto (b) edits place 1; Caro (c)
-- is a stranger who owns place 4.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7443'),
  ('00000000-0000-4000-8000-0000000b7443'),
  ('00000000-0000-4000-8000-0000000c7443');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7443'),
  ('00000000-0000-4000-8000-0000000b7443'),
  ('00000000-0000-4000-8000-0000000c7443');
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-00000001744' || n)::uuid, 'mesita-7443-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from generate_series(1, 4) n;
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  ('00000000-0000-4000-8000-000000017441', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner'),
  ('00000000-0000-4000-8000-000000017442', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner'),
  ('00000000-0000-4000-8000-000000017441', '00000000-0000-4000-8000-0000000b7443', 'invite', 'infinity', 'editor'),
  ('00000000-0000-4000-8000-000000017444', '00000000-0000-4000-8000-0000000c7443', 'review', 'infinity', 'owner');

create function pg_temp.save(p_owner text, p_id uuid, p_places int[], p_people jsonb) returns jsonb language sql as $$
  select public.organization_save(('00000000-0000-4000-8000-0000000' || p_owner || '7443')::uuid, p_id, ' Casa Nopal ',
    (select array_agg(('00000000-0000-4000-8000-00000001744' || n)::uuid) from unnest(p_places) n), p_people, 'test');
$$;
create function pg_temp.org() returns uuid language sql as $$
  select id from public.organizations where owner_id = '00000000-0000-4000-8000-0000000a7443';
$$;
create function pg_temp.beto() returns text language sql as $$
  select coalesce(string_agg(right(place_id::text, 1) || ':' || role, ' ' order by place_id), '') from public.place_members
   where consumer_id = '00000000-0000-4000-8000-0000000b7443' and revoked_at is null;
$$;

select ok(
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.organizations'::regclass, 'public.organization_places'::regclass))
    and not has_table_privilege('authenticated', 'public.organizations', 'SELECT')
    and not has_table_privilege('authenticated', 'public.organization_places', 'INSERT')
    and not has_function_privilege('authenticated', 'public.organization_save(uuid, uuid, text, uuid[], jsonb, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_member_set(uuid, uuid, text, text)', 'EXECUTE'),
  'organizations are EF-only and their functions service-role only'
);

select is(pg_temp.save('a', null, array[1, 2], '[]') ->> 'code', 'changed', 'a team the owner did not confirm refuses the save');
select is((select count(*)::int from public.organizations), 0, 'and creates nothing');
select is(pg_temp.beto(), '1:editor', 'and gives nobody a place');
select is(pg_temp.save('a', null, array[1, 4], '[{"consumer_id":"00000000-0000-4000-8000-0000000b7443","role":"editor"}]') ->> 'code',
  'not_yours', 'another owner''s place is refused');

select is(pg_temp.save('a', null, array[1, 2], '[{"consumer_id":"00000000-0000-4000-8000-0000000b7443","role":"viewer"}]') ->> 'code',
  'ok', 'the confirmed team saves');
select is((select name from public.organizations where id = pg_temp.org()), 'Casa Nopal', 'the name is stored trimmed');
select is(pg_temp.beto(), '1:viewer 2:viewer', 'the confirmed person has the confirmed role on every place');
select is(
  (select notify ->> 'new_bid' from public.place_members
    where consumer_id = '00000000-0000-4000-8000-0000000b7443' and place_id = '00000000-0000-4000-8000-000000017442'),
  'false', 'a place they did not have before starts silent'
);
select is(pg_temp.save('a', null, array[1], '[{"consumer_id":"00000000-0000-4000-8000-0000000b7443","role":"editor"}]') ->> 'code',
  'taken', 'a place is in one organization');
select is(pg_temp.save('c', pg_temp.org(), null, null) ->> 'code', 'not_found', 'only its owner saves an organization');

select is(public.organization_member_set(pg_temp.org(), '00000000-0000-4000-8000-0000000a7443', null, 'test') ->> 'code',
  'cannot_change_owner', 'the owner is never removed');
select is(public.organization_member_set(pg_temp.org(), '00000000-0000-4000-8000-0000000c7443', 'editor', 'test') ->> 'code',
  'not_found', 'a person with no seat in it is never given one');
select public.organization_member_set(pg_temp.org(), '00000000-0000-4000-8000-0000000b7443', 'editor', 'test');
select is(pg_temp.beto(), '1:editor 2:editor', 'a role change reaches every place');

-- With a team, a new place waits for the owner's word.
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000017443', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner');
select is((select count(*)::int from public.organization_places where organization_id = pg_temp.org()), 2,
  'a new place does not join a team by itself');

select public.organization_member_set(pg_temp.org(), '00000000-0000-4000-8000-0000000b7443', null, 'test');
select is(pg_temp.beto(), '', 'removing a person drops every seat');
select is(
  (select count(*)::int from public.place_members
    where consumer_id = '00000000-0000-4000-8000-0000000a7443' and role = 'owner' and revoked_at is null),
  3, 'and leaves the owner''s'
);

-- Alone now, the owner's next place joins by itself.
update public.place_members set revoked_at = now()
 where place_id = '00000000-0000-4000-8000-000000017443' and consumer_id = '00000000-0000-4000-8000-0000000a7443';
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000017443', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner');
select is((select count(*)::int from public.organization_places where organization_id = pg_temp.org()), 3,
  'a lone owner''s new place joins their one organization');

-- A place that changes hands leaves.
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000017441', '00000000-0000-4000-8000-0000000c7443', 'invite', 'infinity', 'editor');
select public.place_transfer_owner('00000000-0000-4000-8000-000000017441',
  (select id from public.place_members where place_id = '00000000-0000-4000-8000-000000017441'
     and consumer_id = '00000000-0000-4000-8000-0000000c7443' and revoked_at is null));
select ok(not exists (select 1 from public.organization_places where place_id = '00000000-0000-4000-8000-000000017441'),
  'a place handed to someone else leaves the organization');

select is((select count(*)::int from public.organizations where owner_id <> '00000000-0000-4000-8000-0000000a7443'), 0,
  'and nobody else gets an organization');

select * from finish();
rollback;
