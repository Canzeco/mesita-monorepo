-- MESITA-5798 — a like the Social feed shows announces { kind: feed, id:
-- place } on the shared topic feed:all; a quiet like, a private member's
-- like, a view, an update that shows nothing new, or the flag off announce
-- nothing. Any signed-in guest hears the topic; nobody else, and nobody
-- sends.
--
-- The trigger's rules are read through a stand-in for realtime_feed_send
-- that records each call (the real one writes a realtime.messages row, which
-- needs a partition for today that Realtime may not have made in a test
-- database). The join check writes its rows inside the newest partition, as
-- realtime_guest_topic.test.sql does.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

-- ━━━ The stand-in: each announcement is one row here ━━━━━━━━━━━━━━━━━━━━━━━━

create temp table announced (place_id uuid) on commit drop;
grant insert, select on announced to public;

create or replace function internal.realtime_feed_send(p_place_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into announced (place_id) values (p_place_id);
$$;

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config c
     set feature_flags = coalesce(c.feature_flags, '{}'::jsonb) || jsonb_build_object('realtime', p_on)
   where c.id = 1;
$$;

create function pg_temp.heard() returns bigint language sql as $$
  select count(*) from announced;
$$;

-- Ana is public (born 1990); Pia is private (social_private); Tom is the
-- test guest (always private). One place.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000a798'),
  ('00000000-0000-4000-8000-00000000b798'),
  ('00000000-0000-4000-8000-00000000c798')
on conflict (id) do nothing;
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-00000000a798', 'Ana', 1990),
  ('00000000-0000-4000-8000-00000000b798', 'Pia', 1990),
  ('00000000-0000-4000-8000-00000000c798', 'Tom', 1990)
on conflict (id) do nothing;
update public.consumers set social_private = true where id = '00000000-0000-4000-8000-00000000b798';
update public.consumers set is_test_guest = true where id = '00000000-0000-4000-8000-00000000c798';
insert into public.places (id, slug, status, content_status, currency, name)
values ('00000000-0000-4000-8000-0000000a5798', 'mesita-5798-probe', 'active', 'generating', 'MXN', 'Feed Probe 5798');

select ok(
  exists (select 1 from public.app_config where id = 1),
  'app_config has its one row, where the realtime flag lives'
);

-- ━━━ Flag off: nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(false);
insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet)
values ('00000000-0000-4000-8000-00000000a798', '00000000-0000-4000-8000-0000000a5798', 'saved', now() - interval '1 hour', false);
select is(pg_temp.heard(), 0::bigint, 'with the realtime flag off, a like announces nothing');
delete from public.place_activity where consumer_id = '00000000-0000-4000-8000-00000000a798';

-- ━━━ Flag on ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(true);

insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet)
values ('00000000-0000-4000-8000-00000000a798', '00000000-0000-4000-8000-0000000a5798', 'saved', now() - interval '1 hour', false);
select is(pg_temp.heard(), 1::bigint, 'a public member''s like announces one event');
select is(
  (select place_id from announced limit 1),
  '00000000-0000-4000-8000-0000000a5798'::uuid,
  'the event names the place, and nobody'
);

update public.place_activity set lat = 19.4, lng = -99.1
 where consumer_id = '00000000-0000-4000-8000-00000000a798' and kind = 'saved';
select is(pg_temp.heard(), 1::bigint, 'an update that shows nothing new announces nothing');

-- consumer-activity-track's re-like: the upsert moves created_at.
update public.place_activity set created_at = now()
 where consumer_id = '00000000-0000-4000-8000-00000000a798' and kind = 'saved';
select is(pg_temp.heard(), 2::bigint, 'a re-like moves the row to the top and announces again');

insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet)
values ('00000000-0000-4000-8000-00000000a798', '00000000-0000-4000-8000-0000000a5798', 'viewed', now(), false);
select is(pg_temp.heard(), 2::bigint, 'a view announces nothing');

insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet)
values ('00000000-0000-4000-8000-00000000b798', '00000000-0000-4000-8000-0000000a5798', 'saved', now(), false),
       ('00000000-0000-4000-8000-00000000c798', '00000000-0000-4000-8000-0000000a5798', 'saved', now(), false);
select is(pg_temp.heard(), 2::bigint, 'a private member''s like and the test guest''s announce nothing');

delete from public.place_activity where consumer_id = '00000000-0000-4000-8000-00000000a798' and kind = 'saved';
insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet)
values ('00000000-0000-4000-8000-00000000a798', '00000000-0000-4000-8000-0000000a5798', 'saved', now(), true);
select is(pg_temp.heard(), 2::bigint, 'a quiet like announces nothing');

update public.place_activity set quiet = false
 where consumer_id = '00000000-0000-4000-8000-00000000a798' and kind = 'saved';
select is(pg_temp.heard(), 3::bigint, 'a quiet like made loud announces once');

-- ━━━ Who hears feed:all ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table probe_day on commit drop as
select coalesce(
  (select max(to_date(right(c.relname, 10), 'YYYY_MM_DD'))
     from pg_inherits i
     join pg_class c on c.oid = i.inhrelid
    where i.inhparent = 'realtime.messages'::regclass
      and c.relname ~ '^messages_\d{4}_\d{2}_\d{2}$'),
  current_date
)::timestamp + interval '12 hours' as at;

insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
select 'feed:all', 'broadcast', 'change',
       '{"kind":"feed","id":"00000000-0000-4000-8000-0000000a5798"}'::jsonb, true, d.at
  from probe_day d;

create or replace function pg_temp.hears(p_role text, p_sub text)
returns bigint language plpgsql as $probe$
declare n bigint;
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then json_build_object('role', p_role)::text
         else json_build_object('sub', p_sub, 'role', p_role)::text end, true);
  perform set_config('realtime.topic', 'feed:all', true);
  execute format('set local role %I', p_role);
  select count(*) into n from realtime.messages where topic = 'feed:all' and extension = 'broadcast';
  reset role;
  perform set_config('realtime.topic', '', true);
  return n;
exception when others then
  reset role;
  raise;
end $probe$;

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000b798'),
  1::bigint,
  'any signed-in guest joining feed:all reads its event'
);

select is(
  pg_temp.hears('anon', null) + pg_temp.hears('authenticated', null),
  0::bigint,
  'a signed-out client, or a token with no user, joins nothing'
);

create or replace function pg_temp.guest_sends()
returns text language plpgsql as $probe$
declare
  verdict text;
  v_at timestamp;
begin
  select at into v_at from probe_day;
  begin
    perform set_config('request.jwt.claims',
      '{"sub":"00000000-0000-4000-8000-00000000a798","role":"authenticated"}', true);
    perform set_config('realtime.topic', 'feed:all', true);
    set local role authenticated;
    insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
    values ('feed:all', 'broadcast', 'change', '{"kind":"feed"}'::jsonb, true, v_at);
    reset role;
    verdict := 'OK';
  exception when others then
    reset role;
    verdict := sqlstate;
  end;
  return verdict;
end $probe$;

select is(pg_temp.guest_sends(), '42501', 'a signed-in guest writing to feed:all is refused');

select * from finish();
rollback;
