-- MESITA-5762 — two waiters open a checkout for the same guest at once, at
-- two places, with one slot of pay_bill_checkouts_per_guest_hour left: one
-- bill is written, the other open is refused checkout_limit and logged. Run
-- for real with two more sessions (dblink): the first open held inside its
-- transaction while the second is seen waiting, then both sent at once.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end (and at the start, for a run that died). Every id ends in 5762. The
-- limit's own row is set for the run and put back as it was.

-- ── Local stack only (MESITA-5593) ──
-- This file commits rows, so it must never run on production. It stops here,
-- before it creates anything, unless BOTH are true of the server:
--   · it does not serve TLS (`ssl` is off). The local stack's Postgres has no
--     certificate; the cloud project's always has one, and `ssl` is a server
--     setting no session or role can change;
--   · it answers on a socket, loopback or a private address (Docker's).
-- psql keeps going after an error unless told to stop; pg_prove tells it, a
-- bare `psql -f` does not, so the file says it too.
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
    raise exception 'pay_bill_checkout_limit_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
begin
  delete from public.pay_bills where consumer_id::text like '00000000-0000-4000-8000-00009___5762';
  delete from public.pay_codes where consumer_id::text like '00000000-0000-4000-8000-00009___5762';
  delete from public.app_limit_takes where key = 'pay_bill_checkouts_per_guest_hour' and subject like '00000000-0000-4000-8000-00009___5762';
  delete from public.app_limit_hits where key = 'pay_bill_checkouts_per_guest_hour' and subject like '00000000-0000-4000-8000-00009___5762';
  delete from public.places where id in ('00000000-0000-4000-8000-000000035762', '00000000-0000-4000-8000-000000045762');
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5762';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5762';
end $$;
select pg_temp.clean();

create temp table had as select exists (select 1 from pg_extension where extname = 'dblink') as dblink;
create extension if not exists dblink with schema extensions;

-- The limit as it stood, put back at the end.
create temp table was as
  select max, window_seconds, enabled from public.app_limits where key = 'pay_bill_checkouts_per_guest_hour';

-- ── A second door into this database ──
-- A role that is not a superuser must log in with a password, so the route
-- over the network address comes first; the local stack's password is the
-- Supabase default.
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
      perform dblink_connect('probe5762', c);
      perform dblink_disconnect('probe5762');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(10);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000035762', 'mesita-5762-race-a', 'active', 'generating', 'MXN', 'Race Place A'),
  ('00000000-0000-4000-8000-000000045762', 'mesita-5762-race-b', 'active', 'generating', 'MXN', 'Race Place B');
-- One slot an hour: the first open takes it, the second is over.
update public.app_limits set max = 1, window_seconds = 3600, enabled = true where key = 'pay_bill_checkouts_per_guest_hour';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5762')::uuid; $$;
create function pg_temp.qr(p_n integer) returns text language sql as $$
  select repeat(md5('qr5762c-' || p_n), 2); $$;
create function pg_temp.new_guest(p_n integer) returns void language plpgsql as $$
begin
  insert into auth.users (id) values (pg_temp.guest(p_n));
  insert into public.consumers (id, first_name) values (pg_temp.guest(p_n), 'Guest') on conflict do nothing;
  perform public.pay_code_set(pg_temp.guest(p_n), pg_temp.qr(p_n));
end $$;
-- The waiter's open at a place, as text another session runs.
create function pg_temp.open(p_n integer, p_place uuid) returns text language sql as $$
  select format('select public.pay_bill_open(%L, null, %L, ''mxn'', false, %L)', pg_temp.qr(p_n), p_place, repeat('d', 64)); $$;
create function pg_temp.bills(p_n integer) returns integer language sql as $$
  select count(*)::integer from public.pay_bills where consumer_id = pg_temp.guest(p_n); $$;
create function pg_temp.hits(p_n integer) returns integer language sql as $$
  select count(*)::integer from public.app_limit_hits
   where key = 'pay_bill_checkouts_per_guest_hour' and subject = pg_temp.guest(p_n)::text; $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5762', 'b5762'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5762', 'b5762'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
  end loop;
end $$;
-- The first open runs and stays open in its transaction; the second is sent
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
  perform dblink_exec('a5762', 'begin');
  select r into a from dblink('a5762', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5762', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5762', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5762');
  perform dblink_exec('a5762', 'commit');
  select r into b from dblink_get_result('b5762') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_locked and v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment.
create function pg_temp.at_once(p_one text, p_other text) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  perform dblink_send_query('a5762', p_one);
  perform dblink_send_query('b5762', p_other);
  select r into a from dblink_get_result('a5762') as t(r jsonb);
  select r into b from dblink_get_result('b5762') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

create temp table res (k text primary key, v jsonb);

-- ━━━ The first open held open; the second, at another place, waits ━━━━━━━━━

select pg_temp.new_guest(1);
insert into res select 'race', pg_temp.race(
  pg_temp.open(1, '00000000-0000-4000-8000-000000035762'),
  pg_temp.open(1, '00000000-0000-4000-8000-000000045762'));
select is((select v->>'error' from res where k = 'race'), null, 'the race ran');
select is((select v->'first'->>'outcome' from res where k = 'race'), 'opened', 'the first waiter opens the checkout');
select ok((select (v->>'waited')::boolean from res where k = 'race'), 'the second waits for the first to finish');
select is((select array[v->'second'->>'ok', v->'second'->>'code'] from res where k = 'race'), array['false', 'checkout_limit'],
  'then is refused: the slot is gone');
select is(pg_temp.bills(1), 1, 'one bill row, not two');
select is(pg_temp.hits(1), 1, 'and the refusal is logged once');

-- ━━━ Both sent at the same moment ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.new_guest(2);
insert into res select 'once', pg_temp.at_once(
  pg_temp.open(2, '00000000-0000-4000-8000-000000035762'),
  pg_temp.open(2, '00000000-0000-4000-8000-000000045762'));
select is((select v->>'error' from res where k = 'once'), null, 'both opens ran');
select is((select array_agg(x order by x) from res, lateral unnest(array[v->'one'->>'code', v->'other'->>'code']) x where k = 'once'),
  array['checkout_limit', null], 'exactly one of the two is refused');
select is(pg_temp.bills(2), 1, 'one bill row');
select is(pg_temp.hits(2), 1, 'one hit');

-- ━━━ Leave nothing behind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.app_limits l set max = w.max, window_seconds = w.window_seconds, enabled = w.enabled
  from was w where l.key = 'pay_bill_checkouts_per_guest_hour';
select pg_temp.clean();
do $$
begin
  if not (select dblink from had) then drop extension dblink; end if;
end;
$$;

select * from finish();
