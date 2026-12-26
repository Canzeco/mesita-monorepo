-- MESITA-6168 — a spent claim code is not lost to a failed approval, the three-a-day
-- request cap counts under one lock, and the views log pages without dropping
-- events that share a timestamp and carries each signed-out visit's session id.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6168'),
  ('00000000-0000-4000-8000-0000000b6168');
insert into public.consumers (id, first_name, deleted_at, birth_year) values
  ('00000000-0000-4000-8000-0000000a6168', 'Spender', null, 1990),
  ('00000000-0000-4000-8000-0000000b6168', 'Requester', null, 1990);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006168', 'mesita-6168-probe', 'active', 'generating', 'MXN', 'Guards Probe');

-- ── spend and approve ───────────────────────────────────────────────────────
select is(
  public.place_code_spend_and_approve('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000a6168', repeat('a', 64)),
  '{"ok": false, "code": "expired"}'::jsonb,
  'no such code: expired, nothing approved'
);

insert into public.place_verification_codes (place_id, consumer_id, code_hash, expires_at)
values ('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000a6168', repeat('a', 64), now() + interval '10 minutes');

-- Force the approval to fail after the code row is deleted: a trigger refuses
-- the seat internal.place_verification_grant inserts. The message proves the
-- raise came from inside the grant, so the delete had already run.
create function public.t7990_no_seat() returns trigger language plpgsql as $$
begin
  raise exception 't7990: no seat';
end $$;
create trigger t7990_no_seat before insert on public.place_members for each row execute function public.t7990_no_seat();

select throws_ok(
  $$select public.place_code_spend_and_approve('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000a6168', repeat('a', 64))$$,
  'P0001',
  't7990: no seat',
  'an approval that fails raises'
);

drop trigger t7990_no_seat on public.place_members;
select is(
  (select count(*)::int from public.place_verification_codes where place_id = '00000000-0000-4000-8000-000000006168'),
  1,
  'the code is still there after the failed approval: it was not spent'
);
select is(
  public.place_code_spend_and_approve('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000a6168', repeat('a', 64)),
  '{"ok": true}'::jsonb,
  'the matching code is spent and the guest approved'
);
select is(
  (select count(*)::int from public.place_verification_codes where place_id = '00000000-0000-4000-8000-000000006168'),
  0,
  'the code is gone once spent'
);
select is(
  (select role from public.place_members
    where place_id = '00000000-0000-4000-8000-000000006168' and consumer_id = '00000000-0000-4000-8000-0000000a6168' and revoked_at is null),
  'owner',
  'the guest owns the place'
);

-- ── the request cap ─────────────────────────────────────────────────────────
insert into public.place_verification_requests (place_id, consumer_id, name, role, status, decided_at) values
  ('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000b6168', 'Ana', 'Owner', 'rejected', now()),
  ('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000b6168', 'Ana', 'Owner', 'rejected', now());

select is(
  public.place_verification_request_create('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000b6168', 'Ana', 'Owner', '+525512345678', null, 2),
  '{"ok": false, "code": "too_many_requests"}'::jsonb,
  'two requests in the day and a cap of two: refused'
);
select is(
  public.place_verification_request_create('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000b6168', 'Ana', 'Owner', '+525512345678', null, 3),
  '{"ok": true, "outcome": "pending"}'::jsonb,
  'under the cap: the pending request is stored'
);
select is(
  public.place_verification_request_create('00000000-0000-4000-8000-000000006168', '00000000-0000-4000-8000-0000000b6168', 'Ana', 'Owner', '+525512345678', null, 3),
  '{"ok": true, "outcome": "already_pending"}'::jsonb,
  'a second ask while one is pending is not another row'
);

-- ── the views log ───────────────────────────────────────────────────────────
-- Three signed-out opens at one instant: a page of two must not lose the third.
insert into public.place_events (consumer_id, place_id, kind, created_at, anonymous_id) values
  (null, '00000000-0000-4000-8000-000000006168', 'viewed', '2026-12-01 10:00:00+00', '00000000-0000-4000-8000-00000000c001'),
  (null, '00000000-0000-4000-8000-000000006168', 'viewed', '2026-12-01 10:00:00+00', '00000000-0000-4000-8000-00000000c002'),
  (null, '00000000-0000-4000-8000-000000006168', 'viewed', '2026-12-01 10:00:00+00', '00000000-0000-4000-8000-00000000c003');

select results_eq(
  $$ select anonymous_id from public.place_views_log('00000000-0000-4000-8000-000000006168', null, 31) order by event_id $$,
  $$ values ('00000000-0000-4000-8000-00000000c001'::uuid), ('00000000-0000-4000-8000-00000000c002'::uuid), ('00000000-0000-4000-8000-00000000c003'::uuid) $$,
  'each signed-out open carries its own session id'
);
select results_eq(
  $$ select anonymous_id from public.place_views_log(
       '00000000-0000-4000-8000-000000006168', '2026-12-01 10:00:00+00', 31, null, 'viewed',
       (select id from public.place_events where anonymous_id = '00000000-0000-4000-8000-00000000c002')) $$,
  $$ values ('00000000-0000-4000-8000-00000000c003'::uuid) $$,
  'the cursor of the last row on the page returns the event that shared its timestamp'
);

select * from finish();
rollback;
