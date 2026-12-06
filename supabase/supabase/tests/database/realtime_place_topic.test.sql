-- MESITA-5806 — a place's live members (and Mesita staff) hear its Realtime
-- topic, `place:<place id>`; nobody else does.
--
-- Realtime decides a private join the way realtime_guest_topic.test.sql
-- shows: it writes a message row for the topic, then reads it back as the
-- joining user. A row that comes back is an allowed join; none is refused.
-- The publisher's half is pinned in _shared/core/realtime.test.ts.

begin;

create extension if not exists pgtap with schema public;

select plan(12);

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

-- Two places, A and B. Ana is a live member of A; Beto was a member of A
-- and was removed; Caro is a member of B only. Staff is in super_admins.
insert into auth.users (id, email)
values ('00000000-0000-4000-8000-00000000a806', 'ana-5806@test.mesita'),
       ('00000000-0000-4000-8000-00000000b806', 'beto-5806@test.mesita'),
       ('00000000-0000-4000-8000-00000000c806', 'caro-5806@test.mesita'),
       ('00000000-0000-4000-8000-00000000d806', 'staff-5806@test.mesita')
on conflict (id) do nothing;

insert into public.consumers (id)
values ('00000000-0000-4000-8000-00000000a806'),
       ('00000000-0000-4000-8000-00000000b806'),
       ('00000000-0000-4000-8000-00000000c806')
on conflict (id) do nothing;

insert into public.places (id, slug, status, content_status, currency, name)
values ('00000000-0000-4000-8000-0000000a5806', 'mesita-5806-probe-a', 'active', 'generating', 'MXN', 'Place A 5806'),
       ('00000000-0000-4000-8000-0000000b5806', 'mesita-5806-probe-b', 'active', 'generating', 'MXN', 'Place B 5806');

insert into public.place_members (place_id, consumer_id, method, role, verified_at, expires_at, revoked_at)
values ('00000000-0000-4000-8000-0000000a5806', '00000000-0000-4000-8000-00000000a806', 'invite', 'owner', now(), 'infinity', null),
       ('00000000-0000-4000-8000-0000000a5806', '00000000-0000-4000-8000-00000000b806', 'invite', 'editor', now(), 'infinity', now()),
       ('00000000-0000-4000-8000-0000000b5806', '00000000-0000-4000-8000-00000000c806', 'invite', 'editor', now(), 'infinity', null);

insert into public.super_admins (email, user_id)
values ('staff-5806@test.mesita', '00000000-0000-4000-8000-00000000d806')
on conflict (email) do update set user_id = excluded.user_id;

-- One event on each place's topic, as the server publishes it; A's topic
-- also holds a presence row.
insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
select t.topic, t.extension, 'change', '{"kind":"voucher"}'::jsonb, true, d.at
  from probe_day d,
       (values
         ('place:00000000-0000-4000-8000-0000000a5806', 'broadcast'),
         ('place:00000000-0000-4000-8000-0000000b5806', 'broadcast'),
         ('place:00000000-0000-4000-8000-0000000a5806', 'presence')
       ) as t(topic, extension);

-- How many of a topic's rows a client reads when it joins that topic.
create or replace function pg_temp.hears(p_role text, p_sub text, p_email text, p_topic text, p_extension text default 'broadcast', p_provider text default 'google')
returns bigint language plpgsql as $probe$
declare n bigint;
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then json_build_object('role', p_role)::text
         else json_build_object('sub', p_sub, 'role', p_role, 'email', p_email,
                           'app_metadata', json_build_object('provider', p_provider, 'providers', json_build_array(p_provider)))::text end, true);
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

-- ━━━ A live member hears their place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000a806', 'ana-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000a5806'),
  1::bigint,
  'a live member of A joining place:<A> reads the event published to A'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000c806', 'caro-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000b5806'),
  1::bigint,
  'an editor of B joining place:<B> reads the event published to B'
);

-- ━━━ And no other place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000a806', 'ana-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000b5806'),
  0::bigint,
  'a member of A joining place:<B> reads nothing: the join is refused'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000b806', 'beto-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000a5806'),
  0::bigint,
  'a removed member of A joins nothing'
);

select is(
  pg_temp.hears('anon', null, null, 'place:00000000-0000-4000-8000-0000000a5806')
    + pg_temp.hears('anon', '00000000-0000-4000-8000-00000000a806', 'ana-5806@test.mesita',
                    'place:00000000-0000-4000-8000-0000000a5806'),
  0::bigint,
  'a signed-out client joins no place topic, whatever its token says'
);

select is(
  pg_temp.hears('authenticated', null, null, 'place:00000000-0000-4000-8000-0000000a5806'),
  0::bigint,
  'a token with no user id joins no place topic'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000a806', 'ana-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000a5806', 'presence'),
  0::bigint,
  'the place topic carries broadcast only: presence is not opened'
);

-- ━━━ Mesita staff hear every place, as the console lets them in ━━━━━━━━━━━━━

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000d806', 'staff-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000b5806'),
  1::bigint,
  'Mesita staff joining place:<B> reads its event'
);

select is(
  pg_temp.hears('authenticated', '00000000-0000-4000-8000-00000000d806', 'staff-5806@test.mesita',
                'place:00000000-0000-4000-8000-0000000b5806', 'broadcast', 'email'),
  0::bigint,
  'an email-code session with the operator email joins nothing (MESITA-6230)'
);

-- ━━━ Clients never send ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function pg_temp.ana_sends()
returns text language plpgsql as $probe$
declare
  verdict text;
  v_at timestamp;
begin
  select at into v_at from probe_day;
  begin
    perform set_config('request.jwt.claims',
      '{"sub":"00000000-0000-4000-8000-00000000a806","role":"authenticated"}', true);
    perform set_config('realtime.topic', 'place:00000000-0000-4000-8000-0000000a5806', true);
    set local role authenticated;
    insert into realtime.messages (topic, extension, event, payload, private, inserted_at)
    values ('place:00000000-0000-4000-8000-0000000a5806', 'broadcast', 'change',
            '{"kind":"voucher"}'::jsonb, true, v_at);
    reset role;
    verdict := 'OK';
  exception when others then
    reset role;
    verdict := sqlstate;
  end;
  return verdict;
end $probe$;

select is(
  pg_temp.ana_sends(),
  '42501',
  'a member writing to their own place topic is refused'
);

select ok(
  not has_function_privilege('anon', 'public.realtime_place_listener(text)', 'EXECUTE')
    and (select prosecdef from pg_proc where oid = 'public.realtime_place_listener(text)'::regprocedure),
  'realtime_place_listener is security definer and anon cannot call it'
);

select * from finish();
rollback;
