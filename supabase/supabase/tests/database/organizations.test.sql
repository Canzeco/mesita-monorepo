-- MESITA-7469 — every person has one organization, made by itself and named
-- after them; a place is always in its owner's; one person is the same on
-- every place.

begin;

create extension if not exists pgtap with schema public;

select plan(25);

-- Ana (a) owns places 1 and 2 (and later 3); Beto (b) edits place 1; Caro (c)
-- owns place 4 and has no name; Dani (d) reads Mesita in Spanish.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7443'),
  ('00000000-0000-4000-8000-0000000b7443'),
  ('00000000-0000-4000-8000-0000000c7443'),
  ('00000000-0000-4000-8000-0000000d7443');
insert into public.consumers (id, first_name, last_name, locale) values
  ('00000000-0000-4000-8000-0000000a7443', 'Ana', 'Soto', null),
  ('00000000-0000-4000-8000-0000000b7443', 'Beto', 'Lara', null),
  ('00000000-0000-4000-8000-0000000c7443', null, null, null),
  ('00000000-0000-4000-8000-0000000d7443', 'Dani', 'Ruiz', 'es-MX');
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-00000001744' || n)::uuid, 'mesita-7443-' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from generate_series(1, 4) n;
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  ('00000000-0000-4000-8000-000000017441', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner'),
  ('00000000-0000-4000-8000-000000017442', '00000000-0000-4000-8000-0000000a7443', 'review', 'infinity', 'owner'),
  ('00000000-0000-4000-8000-000000017441', '00000000-0000-4000-8000-0000000b7443', 'invite', 'infinity', 'editor'),
  ('00000000-0000-4000-8000-000000017444', '00000000-0000-4000-8000-0000000c7443', 'review', 'infinity', 'owner');

create function pg_temp.who(x text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000' || x || '7443')::uuid $$;
create function pg_temp.org(x text default 'a') returns uuid language sql as $$
  select id from public.organizations where owner_id = pg_temp.who(x);
$$;
create function pg_temp.held(x text) returns text language sql as $$
  select coalesce(string_agg(right(place_id::text, 1), ' ' order by place_id), '') from public.organization_places
   where organization_id = pg_temp.org(x);
$$;
create function pg_temp.beto() returns text language sql as $$
  select coalesce(string_agg(right(place_id::text, 1) || ':' || role, ' ' order by place_id), '') from public.place_members
   where consumer_id = pg_temp.who('b') and revoked_at is null;
$$;

select ok(
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.organizations'::regclass, 'public.organization_places'::regclass))
    and not has_table_privilege('authenticated', 'public.organizations', 'SELECT')
    and not has_table_privilege('authenticated', 'public.organization_places', 'INSERT')
    and not has_function_privilege('authenticated', 'public.organization_ensure(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_place_move(uuid, text, uuid, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.organization_member_set(uuid, uuid, text, text)', 'EXECUTE'),
  'organizations are EF-only and their functions service-role only'
);

select is((select count(*)::int from public.organizations where owner_id = pg_temp.who('a')), 1, 'an owner has one organization, made by itself');
select is((select name from public.organizations where id = pg_temp.org()), 'Ana Soto Organization', 'named after them');
select is(pg_temp.held('a'), '1 2', 'and every place they own is in it');
select is((select name from public.organizations where id = pg_temp.org('c')), 'My Organization', 'a person with no name still gets one');
select is(pg_temp.org('b'), null, 'a person who owns nothing has none yet');
select is(public.organization_ensure(pg_temp.who('d')), pg_temp.org('d'), 'opening Mesita Business makes it');
select is((select name from public.organizations where id = pg_temp.org('d')), 'Organización de Dani Ruiz', 'in their language');
select is(public.organization_ensure(pg_temp.who('a')), pg_temp.org(), 'asking again makes no second one');
select throws_ok(
  $$insert into public.organizations (name, owner_id) values ('Second', '00000000-0000-4000-8000-0000000a7443')$$,
  '23505', null, 'and the table refuses one'
);
select is(public.organization_ensure(gen_random_uuid()), null, 'nobody gets one without an account');

select is(public.organization_member_set(pg_temp.org(), pg_temp.who('a'), null, 'test') ->> 'code',
  'cannot_change_owner', 'the owner is never removed');
select is(public.organization_member_set(pg_temp.org(), pg_temp.who('c'), 'editor', 'test') ->> 'code',
  'not_found', 'a person with no seat in it is never given one');
select public.organization_member_set(pg_temp.org(), pg_temp.who('b'), 'viewer', 'test');
select is(pg_temp.beto(), '1:viewer 2:viewer', 'a role change reaches every place');

-- The team gets a new place with the role they have.
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000017443', pg_temp.who('a'), 'review', 'infinity', 'owner');
select is(pg_temp.held('a'), '1 2 3', 'a new place joins by itself');
select is(pg_temp.beto(), '1:viewer 2:viewer 3:viewer', 'and the team has it too');
select is(
  (select notify ->> 'new_bid' from public.place_members
    where consumer_id = pg_temp.who('b') and place_id = '00000000-0000-4000-8000-000000017443'),
  'false', 'a place they did not ask for starts silent'
);

select public.organization_member_set(pg_temp.org(), pg_temp.who('b'), null, 'test');
select is(pg_temp.beto(), '', 'removing a person drops every seat');
select is(
  (select count(*)::int from public.place_members
    where consumer_id = pg_temp.who('a') and role = 'owner' and revoked_at is null),
  3, 'and leaves the owner''s'
);

-- An invite is to the organization (MESITA-7536): one that went out before
-- place 3 was added still seats the person at every place, with one role.
insert into public.place_invites (place_id, email, role)
select ('00000000-0000-4000-8000-00000001744' || n)::uuid, 'beto@7443.test', 'viewer' from generate_series(1, 2) n;
select is(public.place_invite_accept('beto@7443.test', pg_temp.who('b')), 2, 'both invites are taken');
select is(pg_temp.beto(), '1:viewer 2:viewer 3:viewer', 'and they are at every place');
insert into public.place_invites (place_id, email, role)
values ('00000000-0000-4000-8000-000000017442', 'beto@7443.test', 'editor');
select is(public.place_invite_accept('beto@7443.test', pg_temp.who('b')), 1, 'an invite to someone on the team is spent');
select is(pg_temp.beto(), '1:viewer 2:viewer 3:viewer', 'and changes nothing');
select public.organization_member_set(pg_temp.org(), pg_temp.who('b'), null, 'test');

-- A place that changes hands goes to the new owner's organization.
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000017441', pg_temp.who('c'), 'invite', 'infinity', 'editor');
select public.place_transfer_owner('00000000-0000-4000-8000-000000017441',
  (select id from public.place_members where place_id = '00000000-0000-4000-8000-000000017441'
     and consumer_id = pg_temp.who('c') and revoked_at is null), gen_random_uuid(), 'staff', false);
select is(pg_temp.held('a') || ' / ' || pg_temp.held('c'), '2 3 / 1 4', 'a place handed to someone else is in their organization');
select is((select count(*)::int from public.organizations where owner_id = pg_temp.who('c')), 1, 'and they still have one');

select * from finish();
rollback;
