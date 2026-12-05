-- MESITA-5794 — every consumer_notifications row tells its guest's topic
-- { kind: "notification", id }, once per guest per statement, only with the
-- flag `realtime` on, with no kind of notification, amount or text.
--
-- realtime.send writes the event as a row of realtime.messages in the
-- writer's transaction, so this file reads those rows back (the same probe as
-- realtime_guest_balance.test.sql).

begin;

create extension if not exists pgtap with schema public;

select plan(9);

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

select has_trigger('public', 'consumer_notifications', 'consumer_notifications_realtime_badge',
  'consumer_notifications carries the badge trigger');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5794'),
  ('00000000-0000-4000-8000-0000000b5794');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5794'),
  ('00000000-0000-4000-8000-0000000b5794');

-- The `notification` events on a guest's topic, oldest first, as their ids.
create function pg_temp.heard(p_guest text) returns text[] language sql as $$
  select coalesce(array_agg(m.payload ->> 'id' order by m.inserted_at, m.id), '{}')
    from realtime.messages m
   where m.topic = 'user:' || p_guest
     and m.event = 'change'
     and m.extension = 'broadcast'
     and m.private
     and m.payload ->> 'kind' = 'notification';
$$;

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config
     set feature_flags = case when p_on then feature_flags || '{"realtime": true}'::jsonb
                              else feature_flags - 'realtime' end
   where id = 1;
$$;

-- ━━━ Flag off: the row is written, nothing is published ━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(false); end $$;
insert into public.consumer_notifications (id, consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000c5794', '00000000-0000-4000-8000-0000000a5794', 'reservation',
        '{"place_name": "Probe"}'::jsonb);

select ok(exists (select 1 from public.consumer_notifications where id = '00000000-0000-4000-8000-0000000c5794'),
  'flag off: the notification is written as before');
select is(pg_temp.heard('00000000-0000-4000-8000-0000000a5794'), '{}'::text[],
  'flag off: nothing reaches the guest''s topic');

-- ━━━ Flag on: one row, one nudge naming it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(true); end $$;
insert into public.consumer_notifications (id, consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000d5794', '00000000-0000-4000-8000-0000000a5794', 'reservation',
        '{"place_name": "Probe"}'::jsonb);

select is(pg_temp.heard('00000000-0000-4000-8000-0000000a5794'),
  array['00000000-0000-4000-8000-0000000d5794'],
  'a written notification tells its guest { kind: notification, id: the row }');

select is(
  (select array_agg(distinct k order by k)
     from realtime.messages m, jsonb_object_keys(m.payload) k
    where m.topic = 'user:00000000-0000-4000-8000-0000000a5794'),
  array['id', 'kind'],
  'the event is { kind, id } and nothing else: no notification kind, no amount, no text'
);

select is(pg_temp.heard('00000000-0000-4000-8000-0000000b5794'), '{}'::text[],
  'another guest hears nothing of it');

-- ━━━ Many rows in one statement: one nudge per guest ━━━━━━━━━━━━━━━━━━━━━━━━

delete from realtime.messages
 where topic in ('user:00000000-0000-4000-8000-0000000a5794', 'user:00000000-0000-4000-8000-0000000b5794');

insert into public.consumer_notifications (consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000a5794', 'credit_ready', '{"key": "probe-5794-a1"}'::jsonb),
       ('00000000-0000-4000-8000-0000000a5794', 'credit_ready', '{"key": "probe-5794-a2"}'::jsonb),
       ('00000000-0000-4000-8000-0000000b5794', 'credit_ready', '{"key": "probe-5794-b1"}'::jsonb);

select ok(
  cardinality(pg_temp.heard('00000000-0000-4000-8000-0000000a5794')) = 1
    and cardinality(pg_temp.heard('00000000-0000-4000-8000-0000000b5794')) = 1,
  'a statement writing many rows sends each guest one nudge'
);

-- ━━━ A repeated key writes nothing and announces nothing ━━━━━━━━━━━━━━━━━━━━

delete from realtime.messages where topic = 'user:00000000-0000-4000-8000-0000000b5794';
insert into public.consumer_notifications (consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000b5794', 'credit_ready', '{"key": "probe-5794-b1"}'::jsonb)
on conflict do nothing;

select is(pg_temp.heard('00000000-0000-4000-8000-0000000b5794'), '{}'::text[],
  'an insert that writes no row (a repeated key) announces nothing');

-- ━━━ Clients cannot run it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('authenticated', 'internal.realtime_announce_notification()', 'EXECUTE')
    and not has_function_privilege('anon', 'internal.realtime_announce_notification()', 'EXECUTE'),
  'client roles cannot run the trigger function'
);

select * from finish();
rollback;
