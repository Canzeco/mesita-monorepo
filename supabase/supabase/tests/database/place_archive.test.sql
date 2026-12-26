-- MESITA-6617 — deleting a place takes the place lock and closes its team and
-- open invites in the same transaction, so no invite can seat a live editor.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6617'),
  ('00000000-0000-4000-8000-0000000b6617');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6617'),
  ('00000000-0000-4000-8000-0000000b6617');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006617', 'mesita-6617-probe', 'active', 'generating', 'MXN', 'Archive Probe');
update public.place_google set google_name = 'Archive Probe' where place_id = '00000000-0000-4000-8000-000000006617';

select ok(
  not has_function_privilege('authenticated', 'public.place_archive(uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_archive(uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_archive(uuid)', 'EXECUTE'),
  'place_archive is service-role only'
);

-- MESITA-6637: the same pinned search_path as the other definer functions.
select ok(
  (select prosecdef and proconfig @> array['search_path=pg_catalog, public, pg_temp']
     from pg_proc where oid = 'public.place_archive(uuid)'::regprocedure),
  'place_archive is security definer with search_path pg_catalog, public, pg_temp'
);

-- The lock key is the one place_invite_accept takes.
select ok(
  (select prosrc from pg_proc where oid = 'public.place_archive(uuid)'::regprocedure)
    like '%pg_advisory_xact_lock(hashtext(''place_verification:'' || p_place_id::text))%'
  and (select prosrc from pg_proc where oid = 'public.place_invite_accept(text, uuid)'::regprocedure)
    like '%pg_advisory_xact_lock(hashtext(''place_verification:'' || v_inv.place_id::text))%',
  'place_archive and place_invite_accept lock the same key'
);

-- An owner, an editor from an invite, and one more open invite.
select (internal.place_verification_grant('00000000-0000-4000-8000-000000006617', '00000000-0000-4000-8000-0000000a6617', 'review', null, null, null) ->> 'member_id')::uuid;
insert into public.place_invites (place_id, email, invited_by) values
  ('00000000-0000-4000-8000-000000006617', 'cook6617@example.com', '00000000-0000-4000-8000-0000000a6617'),
  ('00000000-0000-4000-8000-000000006617', 'open6617@example.com', '00000000-0000-4000-8000-0000000a6617');
select is(place_invite_accept('cook6617@example.com', '00000000-0000-4000-8000-0000000b6617'), 1, 'the editor joins');

select is(
  (place_archive('00000000-0000-4000-8000-000000006617') - 'from'),
  '{"ok": true, "archived_now": true, "members_revoked": 2, "invites_revoked": 1}'::jsonb,
  'the archive revokes the owner, the editor and the open invite'
);

select is((select status::text from public.places where id = '00000000-0000-4000-8000-000000006617'), 'archived', 'the place is archived');
select is(
  (select count(*)::int from public.place_members
    where place_id = '00000000-0000-4000-8000-000000006617' and revoked_at is null),
  0, 'no live member remains'
);
select is(
  (select count(*)::int from public.place_invites
    where place_id = '00000000-0000-4000-8000-000000006617' and accepted_at is null and revoked_at is null),
  0, 'no open invite remains'
);

-- Already archived: no status write, but the close runs again.
insert into public.place_members (place_id, consumer_id, method, expires_at, role, note)
values ('00000000-0000-4000-8000-000000006617', '00000000-0000-4000-8000-0000000b6617', 'invite', 'infinity'::timestamptz, 'editor', 'late');
select is(
  place_archive('00000000-0000-4000-8000-000000006617'),
  '{"ok": true, "from": "archived", "archived_now": false, "members_revoked": 1, "invites_revoked": 0}'::jsonb,
  'a second archive closes a straggler and writes no status'
);

select is(
  place_archive('00000000-0000-4000-8000-00000000dead'),
  '{"ok": false, "code": "not_found"}'::jsonb,
  'an unknown place is not found'
);

select * from finish();
rollback;
