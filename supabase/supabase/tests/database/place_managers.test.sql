-- MESITA-3103 — who runs a place: EF-only tables, one row per (place, guest),
-- approval and the queue move together, and the code-send limits hold.

begin;

create extension if not exists pgtap with schema public;

select plan(15);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a3103'),
  ('00000000-0000-4000-8000-0000000b3103');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a3103'),
  ('00000000-0000-4000-8000-0000000b3103');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000003103', 'mesita-3103-probe', 'active', 'generating', 'MXN', 'Owner Probe');
update public.place_google set google_name = 'Owner Probe' where place_id = '00000000-0000-4000-8000-000000003103';

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.place_members'::regclass, 'public.place_verification_requests'::regclass,
                  'public.place_verification_sends'::regclass))
    and not exists (select 1 from pg_policies where schemaname = 'public'
                     and tablename in ('place_members', 'place_verification_requests', 'place_verification_sends')),
  'ownership tables have RLS on and no policy: the EF-only lockdown'
);

select ok(
  not has_table_privilege('anon', 'public.place_members', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_members', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_members', 'INSERT')
    and not has_table_privilege('authenticated', 'public.place_verification_requests', 'INSERT')
    and not has_table_privilege('authenticated', 'public.place_verification_sends', 'INSERT')
    and not has_function_privilege('authenticated',
      'public.place_verification_decide(text, uuid, uuid, uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('anon',
      'public.place_take_verification_send(uuid, uuid, text)', 'EXECUTE'),
  'client roles hold nothing on ownership; its RPCs are service-role only'
);

-- MESITA-7846: the two functions place_verification_decide splits into keep
-- its ACL.
select ok(
  not has_function_privilege('anon', 'public.place_member_revoke(uuid, uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_member_revoke(uuid, uuid, text, text, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_member_revoke(uuid, uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_verification_request_decide(text, uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_verification_request_decide(text, uuid, text, text, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_verification_request_decide(text, uuid, text, text, uuid)', 'EXECUTE'),
  'the staff revoke and the staff request decision are service-role only'
);

-- ━━━ The queue ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.place_verification_requests (id, place_id, consumer_id, name, role)
values ('00000000-0000-4000-8000-0000000c3103', '00000000-0000-4000-8000-000000003103',
        '00000000-0000-4000-8000-0000000a3103', 'Ana', 'Owner');

select throws_ok(
  $$insert into public.place_verification_requests (place_id, consumer_id, name, role)
    values ('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000a3103', 'Ana', 'Owner')$$,
  '23505', null,
  'a guest has one pending request per place'
);

select isnt(
  (internal.place_verification_grant('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000a3103',
    'review', '00000000-0000-4000-8000-0000000c3103', 'pato@canzeco.com', null) ->> 'member_id')::uuid,
  null,
  'approving a pending request writes the row'
);

select is(
  (select status from public.place_verification_requests where id = '00000000-0000-4000-8000-0000000c3103'),
  'approved',
  'the request closes as approved in the same call'
);

select is(
  (internal.place_verification_grant('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000a3103',
    'review', '00000000-0000-4000-8000-0000000c3103', 'pato@canzeco.com', null) ->> 'member_id')::uuid,
  null,
  'approving the same request twice does nothing'
);

-- ━━━ One row per (place, guest), expired rows re-verify ━━━━━━━━━━━━━━━━━━━━━

update public.place_members set verified_at = now() - interval '400 days', expires_at = now() - interval '35 days'
 where consumer_id = '00000000-0000-4000-8000-0000000a3103';

select lives_ok(
  $$select internal.place_verification_grant('00000000-0000-4000-8000-000000003103',
      '00000000-0000-4000-8000-0000000a3103', 'phone_match', null, null, null)$$,
  'an expired guest re-verifies without tripping the unique index'
);

select is(
  (select count(*)::int from public.place_members
    where consumer_id = '00000000-0000-4000-8000-0000000a3103' and revoked_at is null
      and expires_at > now() and method = 'phone_match'),
  1,
  'the expired row is extended in place, not duplicated'
);

select is(
  (select expires_at from public.place_members
    where consumer_id = '00000000-0000-4000-8000-0000000a3103' and revoked_at is null),
  'infinity'::timestamptz,
  'a verified row never expires; only a revoke ends it (MESITA-3179)'
);

select throws_ok(
  $$insert into public.place_members (place_id, consumer_id, method, expires_at)
    values ('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000a3103', 'review', now() + interval '1 day')$$,
  '23505', null,
  'a second unrevoked row for the same guest is refused'
);

-- ━━━ Send limits ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  array[
    (place_take_verification_send('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000b3103', 'sms') ->> 'code'),
    (place_take_verification_send('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000b3103', 'call') ->> 'code'),
    (place_take_verification_send('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000b3103', 'sms') ->> 'code')
  ],
  array['ok', 'ok', 'ok'],
  'three sends to a place in a day are allowed'
);

select is(
  (place_take_verification_send('00000000-0000-4000-8000-000000003103', '00000000-0000-4000-8000-0000000a3103', 'sms') ->> 'code'),
  'place_limit',
  'the fourth send to a place in 24 hours is refused'
);

-- ━━━ The staff decisions (MESITA-7846) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.place_verification_requests (id, place_id, consumer_id, name, role)
values ('00000000-0000-4000-8000-0000000d3103', '00000000-0000-4000-8000-000000003103',
        '00000000-0000-4000-8000-0000000b3103', 'Beto', 'Owner');

select is(
  array[
    (public.place_verification_request_decide('reject', '00000000-0000-4000-8000-0000000d3103',
      'pato@canzeco.com', 'no', '00000000-0000-4000-8000-0000000a3103') ->> 'code'),
    (public.place_verification_request_decide('approve', '00000000-0000-4000-8000-0000000d3103',
      'pato@canzeco.com', null, '00000000-0000-4000-8000-0000000a3103') ->> 'code')
  ],
  array['ok', 'not_pending'],
  'a rejected request is closed: a later approval of it grants nothing'
);

select is(
  array[
    (public.place_member_revoke(
      (select id from public.place_members
        where consumer_id = '00000000-0000-4000-8000-0000000a3103' and revoked_at is null),
      null, 'pato@canzeco.com', null, '00000000-0000-4000-8000-0000000a3103') ->> 'code'),
    (public.place_member_revoke(
      (select id from public.place_members
        where consumer_id = '00000000-0000-4000-8000-0000000a3103' and revoked_at is null),
      null, 'pato@canzeco.com', null, '00000000-0000-4000-8000-0000000a3103') ->> 'code')
  ],
  array['ok', 'not_found'],
  'the staff revoke ends a live seat once: a second revoke of it finds nothing'
);

select * from finish();
rollback;
