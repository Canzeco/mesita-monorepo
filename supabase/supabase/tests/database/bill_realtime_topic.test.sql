-- MESITA-5740 — a bill tells both screens the moment it changes: the
-- database publishes { version } on the public topic bill:<channel_key>,
-- once per transaction, only with the flag bill_realtime on, and a failed
-- send never fails the bill write.
--
-- realtime.send writes the event as a row of realtime.messages; Realtime
-- broadcasts it from the WAL after commit. This file reads those rows back.
-- The triggers are deferred to commit; `set constraints … immediate` runs
-- them at that point of the test, the way a commit would.

begin;

create extension if not exists pgtap with schema public;

select plan(27);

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

-- ━━━ The key ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_column('public', 'pay_bills', 'channel_key', 'pay_bills has a channel_key');
select col_not_null('public', 'pay_bills', 'channel_key', 'every bill has one');
select ok(
  not has_column_privilege('authenticated', 'public.pay_bills', 'channel_key', 'select')
    and not has_column_privilege('anon', 'public.pay_bills', 'channel_key', 'select'),
  'client roles cannot read it: only the two doors answer it'
);
select ok(
  not has_function_privilege('authenticated', 'internal.realtime_bill_send(text, integer)', 'execute')
    and not has_function_privilege('anon', 'internal.realtime_bill_send(text, integer)', 'execute')
    and not has_function_privilege('authenticated', 'internal.bill_realtime_on()', 'execute'),
  'client roles cannot publish through the bill sender or read the flag'
);
-- MESITA-5824: the screens lost their fast loops, so the flag ships on.
select ok(internal.bill_realtime_on(), 'the migrations leave bill_realtime on: every bill has its topic');

-- ━━━ A place, guests, tickets ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5740');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015740', 'mesita-5740-bill-live', 'active', 'generating', 'MXN', 'Bill Live');
update public.place_google set google_name = 'Bill Live' where place_id = '00000000-0000-4000-8000-000000015740';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015740', 'acct_test_5740', false, true);

-- A new guest and an opened ticket (no credit: they pay outside).
create function pg_temp.ticket(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '5740')::uuid;
  h text := repeat(md5('qr5740' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000015740', 'mxn', false, repeat('d', 64));
  return (o ->> 'bill_id')::uuid;
end $$;

create function pg_temp.bill(p_id uuid) returns public.pay_bills language sql as $$
  select * from public.pay_bills where id = p_id; $$;

-- What the bill's topic heard: the messages, as the client gets them.
create function pg_temp.heard(p_id uuid) returns setof realtime.messages language sql as $$
  select m.*
    from realtime.messages m
    join public.pay_bills b on m.topic = 'bill:' || b.channel_key
   where b.id = p_id
     and m.event = 'change'
     and m.extension = 'broadcast'; $$;

create function pg_temp.heard_count(p_id uuid) returns integer language sql as $$
  select count(*)::integer from pg_temp.heard(p_id); $$;

-- The newest version heard equals the row's version now.
create function pg_temp.heard_now(p_id uuid) returns boolean language sql as $$
  select max((h.payload ->> 'version')::integer) = (pg_temp.bill(p_id)).version
    from pg_temp.heard(p_id) h; $$;

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config
     set feature_flags = case when p_on then coalesce(feature_flags, '{}'::jsonb) || '{"bill_realtime": true}'::jsonb
                              else coalesce(feature_flags, '{}'::jsonb) - 'bill_realtime' end
   where id = 1;
$$;

create temp table t (k text primary key, id uuid);
grant all on t to public;

-- ━━━ Flag off: nothing is sent ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(false); end $$;
insert into t select 'off', pg_temp.ticket(1);
do $$ begin perform public.pay_bill_send((select id from t where k = 'off'), '00000000-0000-4000-8000-000000015740', 0, 30000, 0, repeat('d', 64)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;

select is((pg_temp.bill((select id from t where k = 'off'))).status, 'sent', 'flag off: the bill is sent as before');
select is(pg_temp.heard_count((select id from t where k = 'off')), 0, 'flag off: its topic hears nothing');

-- ━━━ Flag on: open, sent, declined, sent again, accepted, paid ━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.flag(true); end $$;

insert into t select 'a', pg_temp.ticket(2);
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is(pg_temp.heard_count((select id from t where k = 'a')), 1, 'opened: one event');

do $$ begin perform public.pay_bill_send((select id from t where k = 'a'), '00000000-0000-4000-8000-000000015740', 0, 50000, 0, repeat('d', 64)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is(pg_temp.heard_count((select id from t where k = 'a')), 2, 'sent: one more event');
select ok(pg_temp.heard_now((select id from t where k = 'a')), 'carrying the sent version');

do $$ begin perform public.pay_bill_decline((select id from t where k = 'a'), (pg_temp.bill((select id from t where k = 'a'))).consumer_id, 1, false); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is((pg_temp.bill((select id from t where k = 'a'))).status, 'declined', 'the guest declines');
select is(pg_temp.heard_count((select id from t where k = 'a')), 3, 'declined: one more event');

do $$ begin perform public.pay_bill_send((select id from t where k = 'a'), '00000000-0000-4000-8000-000000015740', 1, 40000, 0, repeat('d', 64)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is(pg_temp.heard_count((select id from t where k = 'a')), 4, 'sent again: one more event');

do $$ begin perform public.pay_bill_accept((select id from t where k = 'a'), (pg_temp.bill((select id from t where k = 'a'))).consumer_id, 2,
                              repeat(md5('tok5740a'), 2)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is((pg_temp.bill((select id from t where k = 'a'))).status, 'accepted', 'the guest pays');
select is(pg_temp.heard_count((select id from t where k = 'a')), 5,
  'accepted: one event, however many times the call wrote the row');
select ok(pg_temp.heard_now((select id from t where k = 'a')), 'carrying the version as the call left it');

do $$ begin perform public.pay_bill_receive((select id from t where k = 'a'), '00000000-0000-4000-8000-000000015740', 2, repeat('d', 64)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is((pg_temp.bill((select id from t where k = 'a'))).status, 'paid', 'the waiter receives: paid');
select is(pg_temp.heard_count((select id from t where k = 'a')), 6, 'paid: one more event');

-- ━━━ Ended ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into t select 'x', pg_temp.ticket(3);
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
do $$ begin perform public.pay_bill_send((select id from t where k = 'x'), '00000000-0000-4000-8000-000000015740', 0, 20000, 0, repeat('d', 64)); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
do $$ begin perform public.pay_bill_end((select id from t where k = 'x'), 'guest', null, (pg_temp.bill((select id from t where k = 'x'))).consumer_id); end $$;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate;
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is(pg_temp.heard_count((select id from t where k = 'x')), 3, 'opened, sent, ended: one event each');

-- ━━━ The payload: version only, on a public topic ━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select array_agg(distinct k order by k)
     from pg_temp.heard((select id from t where k = 'a')) h, jsonb_object_keys(h.payload - 'id') k),
  array['version'],
  'every payload is { version } (realtime.send stamps only its own message id)'
);
select ok(
  not exists (
    select 1
      from (select id from t where k in ('a', 'x')) bt
      cross join lateral pg_temp.heard(bt.id) h
      join public.pay_bills b on b.id = bt.id
     where h.private
        or (h.payload ->> 'id') in (b.id::text, b.consumer_id::text, b.place_id::text, b.channel_key)
        or h.topic like '%' || b.id::text || '%'),
  'public topics that name no id of ours, and no payload carries one'
);
select is(
  (select count(distinct b.channel_key)::integer from public.pay_bills b
    where b.id in (select id from t) and b.channel_key ~ '^[0-9a-f]{32}$'
      and b.channel_key <> replace(b.id::text, '-', '')),
  3,
  'each bill has its own 128-bit key, not its id'
);
select is(pg_temp.heard_count((select id from t where k = 'off')), 0, 'the flag-off bill''s topic still heard nothing');

-- ━━━ A send that fails never fails the bill write ━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.realtime_bill_send(p_channel_key text, p_version integer)
returns void language plpgsql as $$
begin
  raise exception 'realtime is down';
end $$;

insert into t select 'fail', pg_temp.ticket(4);
select lives_ok(
  $$ select public.pay_bill_send((select id from t where k = 'fail'), '00000000-0000-4000-8000-000000015740', 0, 10000, 0, repeat('d', 64)) $$,
  'with the send failing, the waiter still sends the bill'
);
select lives_ok(
  $$ set constraints pay_bills_realtime_insert, pay_bills_realtime_update immediate $$,
  'and the commit point, where the send fails, raises nothing'
);
set constraints pay_bills_realtime_insert, pay_bills_realtime_update deferred;
select is((pg_temp.bill((select id from t where k = 'fail'))).status || ':' || (pg_temp.bill((select id from t where k = 'fail'))).version,
  'sent:1', 'and the write stands past the commit point');
select is(pg_temp.heard_count((select id from t where k = 'fail')), 0, 'nothing was heard');

select * from finish();
rollback;
