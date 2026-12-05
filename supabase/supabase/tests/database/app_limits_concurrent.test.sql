-- MESITA-5708 — two takes at once for the last slot of a limit: one is
-- allowed, the other is refused and logged. A take that counted and then
-- wrote would let both through. This file runs the race for real: two more
-- database sessions (dblink), the first left uncommitted while the second
-- starts. Then two different subjects at once: neither waits for the other.
-- Then two takes of one act at once (MESITA-5896): one slot, not two.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so what they write is committed and deleted at the
-- end (and at the start, for a run that died halfway). Everything it writes
-- carries the key test_race_5708.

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
    raise exception 'app_limits_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

create function pg_temp.sweep() returns void language sql as $$
  delete from public.app_limit_takes where key = 'test_race_5708';
  delete from public.app_limit_hits where key = 'test_race_5708';
  delete from public.app_limits where key = 'test_race_5708';
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One take for a subject, as text.
create function pg_temp.take(p_subject text) returns text language sql as $$
  select format($q$select public.limit_take('test_race_5708', %L)$q$, p_subject);
$$;
-- MESITA-5896: one take for a subject and an act (a voucher buy's request_id).
create function pg_temp.take_ref(p_subject text, p_ref text) returns text language sql as $$
  select format($q$select public.limit_take('test_race_5708', %L, %L)$q$, p_subject, p_ref);
$$;

-- True once the session p_pid is waiting for a lock.
create function pg_temp.waits_for_lock(p_pid integer) returns boolean language plpgsql as $$
declare
  v_until timestamptz := clock_timestamp() + interval '15 seconds';
begin
  loop
    if exists (select 1 from pg_locks where pid = p_pid and not granted) then
      return true;
    end if;
    if clock_timestamp() > v_until then return false; end if;
    perform pg_sleep(0.02);
  end loop;
end;
$$;

create function pg_temp.takes(p_subject text) returns integer language sql as $$
  select count(*)::integer from public.app_limit_takes where key = 'test_race_5708' and subject = p_subject;
$$;
create function pg_temp.hits(p_subject text) returns integer language sql as $$
  select count(*)::integer from public.app_limit_hits where key = 'test_race_5708' and subject = p_subject;
$$;

select plan(14);

select pg_temp.sweep();

-- Two takes an hour, and the first one already used: one slot is left.
insert into public.app_limits (key, max, window_seconds) values ('test_race_5708', 2, 3600);
select is(
  public.limit_take('test_race_5708', '00000000-0000-4000-8000-000000015708') ->> 'code', 'ok',
  'the first take is in: one slot is left');

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ The last slot: A takes it and has not committed; B asks ━━━━━━━━━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'code' from extensions.dblink('race_a', pg_temp.take('00000000-0000-4000-8000-000000015708')) as t(r jsonb)),
  'ok', 'the first caller takes the last slot');
select is(pg_temp.takes('00000000-0000-4000-8000-000000015708'), 1,
  'no other session sees that take yet: a caller that counted and then wrote would be let through too');

do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.take('00000000-0000-4000-8000-000000015708')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second caller, started while the first is in flight, waits on the same key and subject');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select array[r ->> 'ok', r ->> 'code'] from extensions.dblink_get_result('race_b') as t(r jsonb)),
  array['false', 'limit'], 'once the first commits, the second is refused');
select is(pg_temp.takes('00000000-0000-4000-8000-000000015708'), 2, 'the limit holds: two takes, not three');
select is(pg_temp.hits('00000000-0000-4000-8000-000000015708'), 1, 'and the refusal is logged once');

-- ━━━ Two subjects at once: neither waits ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- A fresh session for B: the old one still holds the first answer's tail.
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'code' from extensions.dblink('race_a', pg_temp.take('00000000-0000-4000-8000-000000025708')) as t(r jsonb)),
  'ok', 'one subject takes a slot and has not committed');
-- Asked and answered in one call: had it waited on the first subject's lock,
-- this would hang until the statement timeout.
do $$ begin perform extensions.dblink_exec('race_b', $q$set statement_timeout = '10s'$q$); end; $$;
select is(
  (select r ->> 'code' from extensions.dblink('race_b', pg_temp.take('00000000-0000-4000-8000-000000035708')) as t(r jsonb)),
  'ok', 'another subject takes its own slot without waiting for the first');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  array[pg_temp.takes('00000000-0000-4000-8000-000000025708'), pg_temp.takes('00000000-0000-4000-8000-000000035708')],
  array[1, 1], 'each subject holds its one take');

-- ━━━ One act, two takes at once (MESITA-5896) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Two taps of one purchase (one request_id) both reach the take before
-- either has a row: the second waits on the first, then finds its take and
-- writes nothing. One purchase, one slot.
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
truncate race_b;
insert into race_b select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'code' from extensions.dblink('race_a',
     pg_temp.take_ref('00000000-0000-4000-8000-000000045896', '00000000-0000-4000-8000-0000000a5896')) as t(r jsonb)),
  'ok', 'the first tap of the act takes a slot and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b',
  pg_temp.take_ref('00000000-0000-4000-8000-000000045896', '00000000-0000-4000-8000-0000000a5896')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second tap of the same act waits for the first');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select r ->> 'code' from extensions.dblink_get_result('race_b') as t(r jsonb)),
  'again', 'then finds the act''s take');
select is(pg_temp.takes('00000000-0000-4000-8000-000000045896'), 1,
  'and writes none: two taps of one purchase spend one slot');

-- ━━━ Leave nothing behind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$
begin
  perform extensions.dblink_disconnect('race_a');
  perform extensions.dblink_disconnect('race_b');
end;
$$;
select pg_temp.sweep();
do $$
begin
  if not (select was_installed from race_ext) then drop extension dblink; end if;
end;
$$;

select * from finish();
