-- MESITA-5960 — two "Posted a Story" ticks at once (the flag story_reward on).
-- Two real sessions (dblink):
--   · the same bill ticked twice (two waiters' phones, a double tap): one
--     credit; the second waits for the first, then answers already;
--   · two bills of one guest at one place the same day: one credit; the
--     second waits, then answers already_today;
--   · two guests at a place whose credit line holds only one reward: one
--     credit; the second waits, then answers no_room;
-- then the same pairs sent at the same moment, both orders: never two.
--
-- Other sessions only see committed rows, so this file commits its fixtures
-- and the flag, and puts both back at the end (the flag as it was). Every id
-- ends in 5960. The scaffold is pay_bill_send_waiter_code_concurrent.test.sql's.

-- ── Local stack only (MESITA-5593) ──
-- This file commits rows and a flag, so it must never run on production. It
-- stops here, before it creates anything, unless the server does not serve
-- TLS and answers on a socket, loopback or a private address.
\set ON_ERROR_STOP on
do $guard$
declare
  v_addr inet := inet_server_addr();  -- null over a unix socket
  v_private boolean;
begin
  v_private := v_addr is null
    or v_addr <<= any (array['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
                             '::1/128', 'fc00::/7', 'fe80::/10']::inet[]);
  if current_setting('ssl') is distinct from 'off' or not v_private then
    raise exception 'story_reward_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare ps uuid[] := array['00000000-0000-4000-8000-000000055960', '00000000-0000-4000-8000-000000065960']::uuid[];
begin
  delete from public.pay_bill_stories where place_id = any (ps);
  delete from public.wallet_entries where place_id = any (ps);
  delete from public.pay_bills where place_id = any (ps);
  delete from public.places where id = any (ps);
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5960';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5960';
end $$;
select pg_temp.clean();

create temp table had as
  select exists (select 1 from pg_extension where extname = 'dblink') as dblink,
         (select feature_flags -> 'story_reward' from public.app_config where id = 1) as flag;
create extension if not exists dblink with schema extensions;

-- ── A second door into this database ──
create temp table door (dsn text);
do $$
declare
  c text;
  v_err text := '';
begin
  foreach c in array array[
    format('host=%s port=%s dbname=%s user=%s password=postgres connect_timeout=5',
           coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), current_setting('port')::integer),
           current_database(), current_user),
    format('host=127.0.0.1 port=%s dbname=%s user=%s password=postgres connect_timeout=5',
           current_setting('port'), current_database(), current_user),
    format('port=%s dbname=%s user=%s password=postgres connect_timeout=5',
           current_setting('port'), current_database(), current_user)
  ] loop
    begin
      perform dblink_connect('probe5960', c);
      perform dblink_disconnect('probe5960');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(15);

-- ── The fixtures and the flag, committed ──
-- Place A: a MX$10,000 line, room for every reward here. Place B: a MX$80
-- line, room for one MX$50 reward and not two.
insert into public.places (id, slug, status, content_status, currency, name, timezone) values
  ('00000000-0000-4000-8000-000000055960', 'mesita-5960-race-a', 'active', 'generating', 'MXN', 'Story Race A', 'America/Mexico_City'),
  ('00000000-0000-4000-8000-000000065960', 'mesita-5960-race-b', 'active', 'generating', 'MXN', 'Story Race B', 'America/Mexico_City');
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
select l.place_id::uuid, false, gen_random_uuid(), 100000, 'MXN', 18, current_date,
       'ecb', l.local_cents, 200, 1000, 500,
       'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
       'approved', now() - interval '2 days', now() - interval '2 days'
  from (values ('00000000-0000-4000-8000-000000055960', 1000000), ('00000000-0000-4000-8000-000000065960', 8000)) l(place_id, local_cents);
insert into public.place_settings (place_id) values
  ('00000000-0000-4000-8000-000000055960'), ('00000000-0000-4000-8000-000000065960')
on conflict (place_id) do nothing;
update public.place_settings set post_reward_cents = 5000
 where place_id in ('00000000-0000-4000-8000-000000055960', '00000000-0000-4000-8000-000000065960');
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"story_reward": true}'::jsonb
 where id = 1;
select ok(internal.story_reward_on(), 'the flag is on for the run');
-- One waiter's code at each place: the tick pays only a coded bill.
insert into public.place_waiter_codes (place_id, name, code_hash) values
  ('00000000-0000-4000-8000-000000055960', 'Beto', repeat('c', 64)),
  ('00000000-0000-4000-8000-000000065960', 'Ana', repeat('c', 64));

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5960')::uuid; $$;
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 40) g;
insert into public.consumers (id, first_name) select pg_temp.guest(g), 'Guest' from generate_series(1, 40) g
on conflict do nothing;

-- A bill guest p_n paid at place p_place a moment ago.
create function pg_temp.bill(p_n integer, p_place uuid default '00000000-0000-4000-8000-000000055960') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, bill_cents, quote,
                                staff_key_hash, waiter_code_id, expires_at, deadline_at, tender, cash_cents, paid_at, created_at)
  values (v, pg_temp.guest(p_n), p_place, false, 'mxn', 'paid', 30000, '{}'::jsonb,
          repeat('d', 64), (select c.id from public.place_waiter_codes c where c.place_id = p_place), now() + interval '5 minutes', now() + interval '5 minutes', 'cash', 30000,
          now() - interval '1 minute', now() - interval '6 minutes');
  return v;
end $$;

-- ── The call, as text another session runs ──
create function pg_temp.tick(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_story_reward(%L, place_id, staff_key_hash) from public.pay_bills where id = %L', p_bill, p_bill); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5960', 'b5960'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5960', 'b5960'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
  end loop;
end $$;

-- The first call runs and stays open in its transaction; the second is sent
-- and must wait; the first commits; the second answers.
create function pg_temp.race(p_first text, p_second text) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
  v_busy integer;
begin
  perform pg_temp.dial();
  perform dblink_exec('a5960', 'begin');
  select r into a from dblink('a5960', p_first) as t(r jsonb);
  perform dblink_send_query('b5960', p_second);
  perform pg_sleep(0.5);
  v_busy := dblink_is_busy('b5960');
  perform dblink_exec('a5960', 'commit');
  select r into b from dblink_get_result('b5960') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment, one or the other a hair ahead.
create function pg_temp.at_once(p_one text, p_other text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b5960', p_other);
    perform dblink_send_query('a5960', p_one);
  else
    perform dblink_send_query('a5960', p_one);
    perform dblink_send_query('b5960', p_other);
  end if;
  select r into a from dblink_get_result('a5960') as t(r jsonb);
  select r into b from dblink_get_result('b5960') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

create function pg_temp.one(p jsonb) returns text language sql as $$
  select coalesce(p->>'outcome', p->>'code'); $$;
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', pg_temp.one(p->'first'), '>', pg_temp.one(p->'second'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;
-- The story credits of guest p_n.
create function pg_temp.credits(p_n integer) returns integer language sql as $$
  select count(*)::integer from public.wallet_entries where consumer_id = pg_temp.guest(p_n) and kind = 'story'; $$;

-- ── The same bill twice: one credit ──
create temp table s (k text primary key, id uuid, r jsonb);
insert into s (k, id) values ('same', pg_temp.bill(1));
update s set r = pg_temp.race(pg_temp.tick(id), pg_temp.tick(id)) where k = 'same';
select is((select pg_temp.said(r) from s where k = 'same'), 'rewarded > already waited',
  'the same bill ticked twice: the second waits for the first, then answers already');
select is(pg_temp.credits(1), 1, 'one credit');

-- ── Two bills of one guest the same day: one credit ──
insert into s (k, id) values ('day1', pg_temp.bill(2)), ('day2', pg_temp.bill(2));
update s set r = pg_temp.race(pg_temp.tick((select id from s where k = 'day1')), pg_temp.tick((select id from s where k = 'day2')))
 where k = 'day1';
select is((select pg_temp.said(r) from s where k = 'day1'), 'rewarded > already_today waited',
  'two bills of one guest the same day: the second waits, then answers already_today');
select is(pg_temp.credits(2), 1, 'one credit');

-- ── Two guests, room for one: one credit ──
insert into s (k, id) values ('room1', pg_temp.bill(3, '00000000-0000-4000-8000-000000065960')),
                             ('room2', pg_temp.bill(4, '00000000-0000-4000-8000-000000065960'));
update s set r = pg_temp.race(pg_temp.tick((select id from s where k = 'room1')), pg_temp.tick((select id from s where k = 'room2')))
 where k = 'room1';
select is((select pg_temp.said(r) from s where k = 'room1'), 'rewarded > no_room waited',
  'two guests where the line holds one reward: the second waits, then answers no_room');
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000065960', 'mxn', false), 5000,
  'the place owes one reward, never more than its line');

-- ── At the same moment, both orders ──
create temp table f (n integer primary key, a uuid, b uuid, pair text, r jsonb);
-- The same bill twice: guests 5 to 10.
insert into f (n, a, pair) select g, pg_temp.bill(g), 'same' from generate_series(5, 10) g;
update f set b = a where pair = 'same';
-- Two bills of one guest: guests 11 to 16.
insert into f (n, a, b, pair) select g, pg_temp.bill(g), pg_temp.bill(g), 'day' from generate_series(11, 16) g;

update f set r = pg_temp.at_once(pg_temp.tick(a), pg_temp.tick(b), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from f), null, 'twelve pairs at the same moment: no call fails');
select is((select array_agg(n order by n) from f where pg_temp.credits(n) <> 1), null,
  'every guest holds exactly one credit');
select is((select array_agg(n order by n) from f
            where pair = 'same'
              and array[pg_temp.one(r->'one'), pg_temp.one(r->'other')] not in (array['rewarded', 'already'], array['already', 'rewarded'])),
  null, 'the same bill: each pair one rewarded, the other already');
select is((select array_agg(n order by n) from f
            where pair = 'day'
              and array[pg_temp.one(r->'one'), pg_temp.one(r->'other')] not in (array['rewarded', 'already_today'], array['already_today', 'rewarded'])),
  null, 'two bills of one guest: each pair one rewarded, the other already_today');
select is((select count(*)::integer from public.pay_bill_stories where place_id = '00000000-0000-4000-8000-000000055960'),
  (select count(*)::integer from public.wallet_entries where place_id = '00000000-0000-4000-8000-000000055960' and kind = 'story'),
  'every credit has its tick and every tick its credit');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
update public.app_config
   set feature_flags = case when (select flag from had) is null then coalesce(feature_flags, '{}'::jsonb) - 'story_reward'
                            else coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('story_reward', (select flag from had)) end
 where id = 1;
select is(
  (select count(*)::integer from public.places where id in ('00000000-0000-4000-8000-000000055960', '00000000-0000-4000-8000-000000065960'))
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5960'),
  0, 'the committed fixtures are deleted');
select is((select feature_flags -> 'story_reward' from public.app_config where id = 1), (select flag from had),
  'the flag is as it was');
select is((select count(*)::integer from public.pay_bill_stories where place_id in ('00000000-0000-4000-8000-000000055960', '00000000-0000-4000-8000-000000065960')),
  0, 'no tick is left');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
