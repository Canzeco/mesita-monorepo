-- MESITA-5798 — a like the Social feed shows announces { kind: feed, id:
-- place } on the shared topic feed:all; a quiet like, a private member's
-- like, a view, an update that shows nothing new, or the flag off announce
-- nothing. Any signed-in guest hears the topic; nobody else, and nobody
-- sends.
--
-- The real internal.realtime_feed_send runs (MESITA-5891): each
-- announcement is the realtime.messages row realtime.send writes into
-- today's partition (made here, as realtime_guest_balance.test.sql does, if
-- Realtime has not made one), so the argument order, the private flag, the
-- event name and the topic are what the guest app joins. The join check
-- writes its rows inside the newest partition, as
-- realtime_guest_topic.test.sql does.

begin;

create extension if not exists pgtap with schema public;

select plan(16);

-- realtime.messages is partitioned by day and Realtime makes the partitions;
-- realtime.send stamps now(). A partition for today, if Realtime has not made
-- one here yet (rolled back with the test).
do $$
declare
  d date := (now() at time zone 'utc')::date;
begin
  if not exists (
    select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid
     where i.inhparent = 'realtime.messages'::regclass
       and c.relname = 'messages_' || to_char(d, 'YYYY_MM_DD')
  ) then
    execute format(
      'create table realtime.%I partition of realtime.messages for values from (%L) to (%L)',
      'messages_' || to_char(d, 'YYYY_MM_DD'), d::timestamp, (d + 1)::timestamp);
  end if;
exception when others then
  raise notice 'probe partition not made: %', sqlerrm;
end
$$;

select ok(internal.realtime_partition_ready(),
  'realtime.messages has a partition for today: realtime.send keeps the message');
select ok(not internal.realtime_partition_ready('1990-01-01 12:00+00'),
  'a day with no partition reads as not ready (realtime.send would drop the message)');

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config c
     set feature_flags = coalesce(c.feature_flags, '{}'::jsonb) || jsonb_build_object('realtime', p_on)
   where c.id = 1;
$$;

-- The announcements on feed:all, as realtime.send wrote them: private,
-- Broadcast, event "change", payload { kind: feed, id: <place> }.
create function pg_temp.heard() returns bigint language sql as $$
  select count(*) from realtime.messages m
   where m.topic = 'feed:all'
     and m.extension = 'broadcast'
     and m.event = 'change'
     and m.private
     and m.payload ->> 'kind' = 'feed'
     and m.payload ->> 'id' = '00000000-0000-4000-8000-0000000a5798';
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
  (select array_agg(distinct k order by k)
     from realtime.messages m, jsonb_object_keys(m.payload) k
    where m.topic = 'feed:all'),
  array['id', 'kind'],
  'the event is { kind: feed, id: place }, privately, under "change": it names the place, and nobody'
);
select ok(
  (select m.inserted_at::date = (now() at time zone 'utc')::date
     from realtime.messages m where m.topic = 'feed:all' limit 1),
  'the real send wrote it into today''s partition'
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

delete from realtime.messages where topic = 'feed:all';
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
