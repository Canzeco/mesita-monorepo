-- MESITA-5700 — a signed-in guest hears their own Realtime topic and no other.
--
-- Realtime decides who may join a private topic the way this file does: it
-- writes a message row for the topic, then reads it back as the joining user
-- (their role, their JWT claims, the topic in realtime.topic()). A row that
-- comes back is a join that is allowed; no row is a join that is refused.
-- The publisher's half (the server sends to `user:<id>`, privately, only with
-- the flag on) is pinned in _shared/core/realtime.test.ts.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

-- realtime.messages is partitioned by day and Realtime makes the partitions.
-- The rows below are stamped inside the newest one that exists, so the test
-- does not depend on today having one.
create temp table probe_day on commit drop as
select coalesce(
  (select max(to_date(right(c.relname, 10), 'YYYY_MM_DD'))
     from pg_inherits i
     join pg_class c on c.oid = i.inhrelid
    where i.inhparent = 'realtime.messages'::regclass
      and c.relname ~ '^messages_\d{4}_\d{2}_\d{2}$'),
  current_date
)::timestamp + interval '12 hours' as at;

select ok(
  exists (select 1 from pg_inherits where inhparent = 'realtime.messages'::regclass),
  'realtime.messages has a partition to write the probe rows into'
);

-- Guest A and guest B each have an event on their own topic, as the server
-- publishes it; A's topic also holds a presence row.
insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
select t.topic, t.extension, 'change', '{"kind":"notification"}'::jsonb, true, d.at
  from probe_day d,
       (values
         ('user:00000000-0000-4000-8000-0000000a5700', 'broadcast'),
         ('user:00000000-0000-4000-8000-0000000b5700', 'broadcast'),
         ('user:00000000-0000-4000-8000-0000000a5700', 'presence')
       ) as t(topic, extension);

-- How many of a topic's rows a client reads when it joins that topic.
-- p_sub null is a client with no signed-in user.
create or replace function pg_temp.hears(p_role text, p_sub text, p_topic text, p_extension text default 'broadcast')
returns bigint language plpgsql as $probe$
declare n bigint;
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then json_build_object('role', p_role)::text
         else json_build_object('sub', p_sub, 'role', p_role)::text end, true);
  perform set_config('realtime.topic', p_topic, true);
  execute format('set local role %I', p_role);
  select count(*) into n from realtime.messages
   where topic = p_topic and extension = p_extension;
  reset role;
  perform set_config('realtime.topic', '', true);
  return n;
exception when others then
  reset role;
  raise;
end $probe$;

-- ━━━ A guest hears their own topic ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-0000000a5700',
                'user:00000000-0000-4000-8000-0000000a5700'),
  1::bigint,
  'guest A joining user:<A> reads the event published to A'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-0000000b5700',
                'user:00000000-0000-4000-8000-0000000b5700'),
  1::bigint,
  'guest B joining user:<B> reads the event published to B'
);

-- ━━━ And nobody else's ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-0000000a5700',
                'user:00000000-0000-4000-8000-0000000b5700'),
  0::bigint,
  'guest A joining user:<B> reads nothing: the join is refused'
);

select is(
  pg_temp.hears('anon', null, 'user:00000000-0000-4000-8000-0000000a5700')
    + pg_temp.hears('anon', null, 'user:')
    + pg_temp.hears('anon', '00000000-0000-4000-8000-0000000a5700',
                    'user:00000000-0000-4000-8000-0000000a5700'),
  0::bigint,
  'an anonymous client joins no topic, whatever its token says'
);

select is(
  pg_temp.hears('authenticated', null, 'user:')
    + pg_temp.hears('authenticated', null, 'user:00000000-0000-4000-8000-0000000a5700'),
  0::bigint,
  'a token with no user id joins no topic'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-0000000a5700',
                'user:00000000-0000-4000-8000-0000000a5700', 'presence'),
  0::bigint,
  'the topic carries broadcast only: presence is not opened'
);

-- ━━━ Clients never send ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'realtime.messages'::regclass)
    and not exists (
      select 1 from pg_policies
       where schemaname = 'realtime' and tablename = 'messages'
         and (cmd <> 'SELECT' or roles && array['anon', 'public']::name[])
    ),
  'realtime.messages has RLS on, no policy that writes, and none for anon: only the server publishes'
);

-- The write itself, as guest A on their own topic: refused by RLS.
create or replace function pg_temp.guest_a_sends()
returns text language plpgsql as $probe$
declare
  verdict text;
  v_at timestamp;
begin
  select at into v_at from probe_day;
  begin
    perform set_config('request.jwt.claims',
      '{"sub":"00000000-0000-4000-8000-0000000a5700","role":"authenticated"}', true);
    perform set_config('realtime.topic', 'user:00000000-0000-4000-8000-0000000a5700', true);
    set local role authenticated;
    insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
    values ('user:00000000-0000-4000-8000-0000000a5700', 'broadcast', 'change',
            '{"kind":"notification"}'::jsonb, true, v_at);
    reset role;
    verdict := 'OK';
  exception when others then
    reset role;
    verdict := sqlstate;
  end;
  return verdict;
end $probe$;

select is(
  pg_temp.guest_a_sends(),
  '42501',
  'a signed-in guest writing to their own topic is refused'
);

select * from finish();
rollback;
