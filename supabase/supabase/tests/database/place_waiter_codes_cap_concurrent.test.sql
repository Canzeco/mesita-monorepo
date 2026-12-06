-- MESITA-5897 — the cap of 50 active waiter codes a place holds, under two
-- saves at once. Two real sessions (dblink) meet on one place with 49 active
-- codes:
--   · two creates: one is made, the other is refused too_many;
--   · a create and a re-enable: the same, one of them, never both;
-- first with the first call held open inside its transaction, so the second
-- is seen WAITING for it (the per-place lock in waiter_code_save), then with
-- both sent at the same moment, several rounds. Never more than 50 active.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction: it commits its fixtures and deletes them at the end, and
-- deletes any left by a run that died before starting. Every id ends in 5897.
-- Nothing here changes the schema or a function; dblink is installed for the
-- run and dropped after if it was not there. The scaffold is
-- place_waiter_codes_concurrent.test.sql's.

-- ── Local stack only (MESITA-5593) ──
-- This file commits rows, so it must never run on production. It stops here,
-- before it creates anything, unless BOTH are true of the server:
--   · it does not serve TLS (`ssl` is off);
--   · it answers on a socket, loopback or a private address (Docker's).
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
    raise exception 'place_waiter_codes_cap_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025897';
begin
  delete from public.place_waiter_codes where place_id = p;
  delete from public.places where id = p;
end $$;
select pg_temp.clean();

create temp table had as select exists (select 1 from pg_extension where extname = 'dblink') as dblink;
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
      perform dblink_connect('probe5897', c);
      perform dblink_disconnect('probe5897');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(10);

-- ── The fixtures, committed: a place with 49 active codes and one disabled ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025897', 'mesita-5897-cap', 'active', 'generating', 'MXN', 'Cap Probe');

create function pg_temp.p() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000025897'::uuid; $$;
create function pg_temp.h(p_code text) returns text language sql as $$
  select repeat(md5('code5897-' || p_code), 2); $$;
select count(*) from generate_series(1, 49) n, public.waiter_code_save(pg_temp.p(), null, 'W' || n, pg_temp.h('w' || n), null, null);
select public.waiter_code_save(pg_temp.p(), null, 'Off', pg_temp.h('off'), true, null);

create function pg_temp.active() returns integer language sql as $$
  select count(*)::integer from public.place_waiter_codes where place_id = pg_temp.p() and disabled_at is null; $$;
-- A create, as text another session runs.
create function pg_temp.create_sql(p_name text) returns text language sql as $$
  select format('select public.waiter_code_save(%L, null, %L, %L, null, null)', pg_temp.p(), p_name, pg_temp.h(p_name)); $$;
-- Re-enabling the disabled code, as text.
create function pg_temp.enable_sql() returns text language sql as $$
  select format('select public.waiter_code_save(%L, %L, null, null, false, null)', pg_temp.p(),
                (select id from public.place_waiter_codes where place_id = pg_temp.p() and name = 'Off')); $$;
-- Back to 49 active and Off disabled: disable whatever a round added. Run
-- and committed through its own session, so the rounds below, inside one DO
-- block here, never hold a row the next round needs.
create function pg_temp.reset() returns integer language plpgsql as $$
begin
  perform dblink_exec((select dsn from door), format(
    'update public.place_waiter_codes set disabled_at = now() where place_id = %L and disabled_at is null and name !~ %L',
    pg_temp.p(), '^W[0-9]+$'));
  return pg_temp.active();
end $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5897', 'b5897'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5897', 'b5897'] loop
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
  perform dblink_exec('a5897', 'begin');
  select r into a from dblink('a5897', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5897', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5897', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5897');
  perform dblink_exec('a5897', 'commit');
  select r into b from dblink_get_result('b5897') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_locked and v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment, either a hair ahead.
create function pg_temp.at_once(p_one text, p_other text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b5897', p_other);
    perform dblink_send_query('a5897', p_one);
  else
    perform dblink_send_query('a5897', p_one);
    perform dblink_send_query('b5897', p_other);
  end if;
  select r into a from dblink_get_result('a5897') as t(r jsonb);
  select r into b from dblink_get_result('b5897') as t(r jsonb);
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
-- Both answers of an at_once, in a fixed order.
create function pg_temp.pair(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    least(pg_temp.one(p->'one'), pg_temp.one(p->'other')) || ' ' || greatest(pg_temp.one(p->'one'), pg_temp.one(p->'other'))); $$;

select is(pg_temp.active(), 49, 'the place starts with 49 active codes');

-- ── Held open: the second waits for the first, then sees 50 ──
select is(pg_temp.said(pg_temp.race(pg_temp.create_sql('X1'), pg_temp.create_sql('Y1'))),
  'created > too_many waited', 'a create in flight: a second create waits for it and is refused too_many');
select is(pg_temp.active(), 50, 'fifty active, not fifty-one');
select is(pg_temp.reset(), 49, 'back to 49');
select is(pg_temp.said(pg_temp.race(pg_temp.create_sql('X2'), pg_temp.enable_sql())),
  'created > too_many waited', 'a create in flight: re-enabling waits for it and is refused too_many');
select is(pg_temp.reset(), 49, 'back to 49 again');

-- ── Both at the same moment, twelve rounds ──
create temp table rounds (n integer primary key, r jsonb, active integer);
do $$
declare
  i integer;
  v jsonb;
begin
  for i in 1 .. 12 loop
    if i <= 8 then
      v := pg_temp.at_once(pg_temp.create_sql('A' || i), pg_temp.create_sql('B' || i), i % 2 = 0);
    else
      v := pg_temp.at_once(pg_temp.create_sql('C' || i), pg_temp.enable_sql(), i % 2 = 0);
    end if;
    insert into rounds values (i, v, pg_temp.active());
    perform pg_temp.reset();
  end loop;
end $$;
select is((select string_agg(distinct r->>'error', ' · ') from rounds), null, 'two saves at the same moment, twelve rounds: no call fails');
select is((select array_agg(distinct pg_temp.pair(r)) from rounds where n <= 8), array['created too_many'],
  'two creates: every round one is made and one is refused');
select is((select count(*)::integer from rounds where n > 8 and pg_temp.pair(r) in ('created too_many', 'saved too_many')), 4,
  'a create and a re-enable: every round one is saved and the other is refused');
select is((select max(active) from rounds), 50, 'never more than 50 active codes');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
