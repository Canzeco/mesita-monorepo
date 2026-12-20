-- MESITA-3120 — a place's team: one owner, editors, invites, transfer.

begin;

create extension if not exists pgtap with schema public;

select plan(22);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a3120'),
  ('00000000-0000-4000-8000-0000000b3120'),
  ('00000000-0000-4000-8000-0000000c3120');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a3120'),
  ('00000000-0000-4000-8000-0000000b3120'),
  ('00000000-0000-4000-8000-0000000c3120');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000003120', 'mesita-3120-probe', 'active', 'generating', 'MXN', 'Team Probe');
update public.place_google set google_name = 'Team Probe' where place_id = '00000000-0000-4000-8000-000000003120';

select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_invites'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_invites')
    and not has_table_privilege('authenticated', 'public.place_invites', 'SELECT')
    and not has_function_privilege('authenticated', 'public.place_invite_accept(text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_transfer_owner(uuid, uuid, uuid, text, boolean)', 'EXECUTE'),
  'invites are EF-only and the team RPCs are service-role only'
);

-- The first approved claim is the owner; the next one asks the owner and gets
-- no seat (MESITA-7447). The rest of this file needs them on the team.
select place_verification_approve('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000a3120', 'review', 365);
select place_verification_approve('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000b3120', 'review', 365);

select is(
  (select role from public.place_members where consumer_id = '00000000-0000-4000-8000-0000000a3120' and revoked_at is null),
  'owner', 'the first approved claim becomes the owner'
);
select is(
  (select count(*)::int from public.place_members where consumer_id = '00000000-0000-4000-8000-0000000b3120'),
  0, 'a later approved claim takes no seat'
);
insert into public.place_members (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000b3120', 'review', 'infinity', 'editor');

select throws_ok(
  $$update public.place_members set role = 'owner' where consumer_id = '00000000-0000-4000-8000-0000000b3120'$$,
  '23505', null,
  'a place has one owner'
);

-- An invite lands as an editor when that email signs in, once.
insert into public.place_invites (place_id, email, invited_by)
values ('00000000-0000-4000-8000-000000003120', 'cook@example.com', '00000000-0000-4000-8000-0000000a3120');

select is(place_invite_accept(' Cook@Example.com ', '00000000-0000-4000-8000-0000000c3120'), 1, 'the invited email takes its invite');
select is(
  (select role || '/' || method from public.place_members where consumer_id = '00000000-0000-4000-8000-0000000c3120' and revoked_at is null),
  'editor/invite', 'an accepted invite is an editor row'
);
select is(place_invite_accept('cook@example.com', '00000000-0000-4000-8000-0000000c3120'), 0, 'a spent invite is not taken twice');

-- An invite open for more than 14 days is not taken (MESITA-6171).
insert into public.place_invites (place_id, email, invited_by, created_at)
values ('00000000-0000-4000-8000-000000003120', 'stale@example.com', '00000000-0000-4000-8000-0000000a3120', now() - interval '15 days');
select is(place_invite_accept('stale@example.com', '00000000-0000-4000-8000-0000000c3120'), 0, 'an invite older than 14 days is not taken');

-- Transfer: Mesita staff make an editor the owner; every other seat ends
-- (MESITA-7481, pinned in place_transfer_owner.test.sql).
select ok(
  (place_transfer_owner('00000000-0000-4000-8000-000000003120',
    (select id from public.place_members where consumer_id = '00000000-0000-4000-8000-0000000b3120' and revoked_at is null),
    '00000000-0000-4000-8000-0000000a3120', 'staff', false) ->> 'ok')::boolean,
  'staff can hand the place to an editor'
);
select is(
  (select string_agg(role, ',' order by consumer_id) from public.place_members
    where place_id = '00000000-0000-4000-8000-000000003120' and revoked_at is null),
  'owner', 'after a transfer there is one owner and nobody else'
);
insert into public.place_members (place_id, consumer_id, method, expires_at, role) values
  ('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000a3120', 'invite', 'infinity', 'editor'),
  ('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000c3120', 'invite', 'infinity', 'editor');

-- Leaving (MESITA-6164): an editor leaves; a second leave finds nothing. An
-- owner never does (MESITA-7469): every place is in its owner's organization,
-- so they move it or take it out there, with a team or alone.
select is(place_member_leave('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000b3120'), 'take_out', 'an owner with editors cannot leave');
select is(place_member_leave('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000a3120'), 'left', 'an editor leaves');
select is(place_member_leave('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000c3120'), 'left', 'the last editor leaves');
insert into public.place_invites (place_id, email, invited_by)
values ('00000000-0000-4000-8000-000000003120', 'late@example.com', '00000000-0000-4000-8000-0000000b3120');
select is(place_member_leave('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000b3120'), 'take_out', 'a sole owner cannot leave either');
select ok(
  exists (select 1 from public.place_invites where place_id = '00000000-0000-4000-8000-000000003120' and accepted_at is null and revoked_at is null),
  'so their open invites stay'
);
select is(place_member_leave('00000000-0000-4000-8000-000000003120', '00000000-0000-4000-8000-0000000a3120'), 'not_found', 'leaving twice finds nothing');

-- Viewers (MESITA-6944): an invite carries its role, and staff can hand
-- the place to a viewer, who becomes the owner.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000d6944');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000d6944');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006944', 'mesita-6944-probe', 'active', 'generating', 'MXN', 'Viewer Probe');
select place_verification_approve('00000000-0000-4000-8000-000000006944', '00000000-0000-4000-8000-0000000a3120', 'review', 365);
insert into public.place_invites (place_id, email, invited_by, role)
values ('00000000-0000-4000-8000-000000006944', 'watch@example.com', '00000000-0000-4000-8000-0000000a3120', 'viewer');
select is(place_invite_accept('watch@example.com', '00000000-0000-4000-8000-0000000d6944'), 1, 'a viewer invite is taken');
select is(
  (select role || '/' || method from public.place_members where place_id = '00000000-0000-4000-8000-000000006944' and consumer_id = '00000000-0000-4000-8000-0000000d6944' and revoked_at is null),
  'viewer/invite', 'an accepted viewer invite is a viewer row'
);
select is(
  place_transfer_owner('00000000-0000-4000-8000-000000006944',
    (select id from public.place_members where place_id = '00000000-0000-4000-8000-000000006944' and consumer_id = '00000000-0000-4000-8000-0000000d6944' and revoked_at is null),
    '00000000-0000-4000-8000-0000000a3120', 'staff', false) ->> 'ok',
  'true', 'staff can hand the place to a viewer'
);
-- A second statement: one statement reads the rows as they were before it.
select is(
  (select string_agg(role, ',' order by consumer_id) from public.place_members
    where place_id = '00000000-0000-4000-8000-000000006944' and revoked_at is null),
  'owner', 'after the handover the viewer is the owner and the old owner has no seat'
);

-- An invite to a deleted place is never taken (MESITA-6604): the place was
-- archived after the invite went out, so signing in seats nobody.
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006604', 'mesita-6604-probe', 'active', 'generating', 'MXN', 'Archived Probe');
insert into public.place_invites (place_id, email, invited_by)
values ('00000000-0000-4000-8000-000000006604', 'ghost@example.com', '00000000-0000-4000-8000-0000000a3120');
update public.places set status = 'archived' where id = '00000000-0000-4000-8000-000000006604';
select is(place_invite_accept('ghost@example.com', '00000000-0000-4000-8000-0000000c3120'), 0, 'an invite to an archived place is not taken');
select ok(
  not exists (select 1 from public.place_members where place_id = '00000000-0000-4000-8000-000000006604' and revoked_at is null),
  'an archived place gains no editor from an old invite'
);

select * from finish();
rollback;
