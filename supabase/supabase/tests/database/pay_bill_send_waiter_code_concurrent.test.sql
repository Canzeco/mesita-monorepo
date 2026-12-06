-- MESITA-5949 — the waiter's code and the Send at once, with the flag
-- waiter_codes on. Two real sessions (dblink) meet on one bill:
--   · the code matched in flight: the Send waits for it (pay_bill_lock), then
--     sees the code and sends;
--   · a wrong code in flight: the Send waits, then is refused code_needed and
--     the bill is not sent;
--   · the Send in flight on a bill with no code answers code_needed alone,
--     and the code that follows still matches.
-- Then the same pairs sent at the same moment: every bill is either sent with
-- its code or not sent at all, never sent without one.
--
-- Other sessions only see committed rows, so this file commits its fixtures
-- and the flag, and puts both back at the end (the flag as it was). Every id
-- ends in 5949. The scaffold is place_waiter_codes_concurrent.test.sql's.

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
    raise exception 'pay_bill_send_waiter_code_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000045949';
begin
  delete from public.pay_bills where place_id = p;
  delete from public.place_waiter_codes where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5949';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5949';
end $$;
select pg_temp.clean();

create temp table had as
  select exists (select 1 from pg_extension where extname = 'dblink') as dblink,
         (select feature_flags -> 'waiter_codes' from public.app_config where id = 1) as flag;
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
      perform dblink_connect('probe5949', c);
      perform dblink_disconnect('probe5949');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(13);

-- ── The fixtures and the flag, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000045949', 'mesita-5949-concurrent', 'active', 'generating', 'MXN', 'Send Probe');

create function pg_temp.h(p_code text) returns text language sql as $$
  select repeat(md5('code5949c-' || p_code), 2); $$;
select public.waiter_code_save('00000000-0000-4000-8000-000000045949', null, 'Ana', pg_temp.h('1111'), null, null);
update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"waiter_codes": true}'::jsonb
 where id = 1;
select ok(internal.waiter_codes_on(), 'the flag is on for the run');

create function pg_temp.bill(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5949')::uuid;
  q text := repeat(md5('qr5949c-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, q);
  o := public.pay_bill_open(q, null, '00000000-0000-4000-8000-000000045949', 'mxn', false, repeat('d', 64));
  return (o->>'bill_id')::uuid;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.try(p_bill uuid, p_code text) returns text language sql as $$
  select format('select public.waiter_code_check(%L, %L, %L, 3)', p_bill, '00000000-0000-4000-8000-000000045949', pg_temp.h(p_code)); $$;
create function pg_temp.send(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_send(%L, %L, 0, 50000, 500, %L)', p_bill, '00000000-0000-4000-8000-000000045949', repeat('d', 64)); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5949', 'b5949'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5949', 'b5949'] loop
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
  v_pid integer;
  v_until timestamptz;
  v_locked boolean;
begin
  perform pg_temp.dial();
  perform dblink_exec('a5949', 'begin');
  select r into a from dblink('a5949', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5949', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5949', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5949');
  perform dblink_exec('a5949', 'commit');
  select r into b from dblink_get_result('b5949') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_locked and v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment, the first or the second a hair ahead.
create function pg_temp.at_once(p_one text, p_other text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b5949', p_other);
    perform dblink_send_query('a5949', p_one);
  else
    perform dblink_send_query('a5949', p_one);
    perform dblink_send_query('b5949', p_other);
  end if;
  select r into a from dblink_get_result('a5949') as t(r jsonb);
  select r into b from dblink_get_result('b5949') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a bill stands: its status | whether it holds a code.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select status || '|' || (waiter_code_id is not null) from public.pay_bills where id = p_bill; $$;
create function pg_temp.one(p jsonb) returns text language sql as $$
  select coalesce(p->>'outcome', p->>'code'); $$;
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', pg_temp.one(p->'first'), '>', pg_temp.one(p->'second'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.bill(g) from generate_series(1, 3) g;

-- ── The code in flight: Send waits, sees it, sends ──
update s set r = pg_temp.race(pg_temp.try(id, '1111'), pg_temp.send(id)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'matched > sent waited',
  'the right code in flight: the Send waits for it, then sends');
select is((select pg_temp.stands(id) from s where n = 1), 'sent|true', 'the bill is sent with its code');

-- ── A wrong code in flight: Send waits, finds no code, sends nothing ──
update s set r = pg_temp.race(pg_temp.try(id, 'x1'), pg_temp.send(id)) where n = 2;
select is((select pg_temp.said(r) from s where n = 2), 'wrong_code > code_needed waited',
  'a wrong code in flight: the Send waits, then is refused code_needed');
select is((select pg_temp.stands(id) from s where n = 2), 'open|false', 'the bill is not sent');

-- ── The Send in flight first: refused; the code after it still matches ──
update s set r = pg_temp.race(pg_temp.send(id), pg_temp.try(id, '1111')) where n = 3;
select is((select pg_temp.said(r) from s where n = 3), 'code_needed > matched waited',
  'a Send with no code in flight: refused; the code waits for it, then matches');
select is((select pg_temp.stands(id) from s where n = 3), 'open|true', 'the bill has its code and is not sent yet');

-- ── Both at the same moment: sent with the code, or not sent ──
create temp table f (n integer primary key, id uuid, pair text, r jsonb);
insert into f (n, id, pair)
select g, pg_temp.bill(g), case when g <= 9 then 'right' else 'wrong' end
  from generate_series(4, 15) g;

update f set r = pg_temp.at_once(pg_temp.try(id, '1111'), pg_temp.send(id), n % 2 = 0) where pair = 'right';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'right'), null,
  'the right code and the Send at the same moment, six bills: no call fails');
select is((select array_agg(pg_temp.stands(id)) from f
            where pair = 'right' and pg_temp.stands(id) not in ('sent|true', 'open|true')),
  null, 'every bill is sent with its code, or has its code and was not sent: never sent without one');

update f set r = pg_temp.at_once(pg_temp.try(id, 'x1'), pg_temp.send(id), n % 2 = 0) where pair = 'wrong';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'wrong'), null,
  'a wrong code and the Send at the same moment, six bills: no call fails');
select is((select array_agg(distinct pg_temp.stands(id)) from f where pair = 'wrong'), array['open|false'],
  'no bill is sent');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
update public.app_config
   set feature_flags = case when (select flag from had) is null then coalesce(feature_flags, '{}'::jsonb) - 'waiter_codes'
                            else coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('waiter_codes', (select flag from had)) end
 where id = 1;
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000045949')
  + (select count(*)::integer from public.place_waiter_codes where place_id = '00000000-0000-4000-8000-000000045949')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5949'),
  0, 'the committed fixtures are deleted');
select is((select feature_flags -> 'waiter_codes' from public.app_config where id = 1), (select flag from had),
  'the flag is as it was');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
