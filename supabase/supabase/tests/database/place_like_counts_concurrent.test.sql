-- MESITA-5587 — two likes at once on one place both count, and a like racing
-- its member going private is never counted. The count is moved by one
-- row-locked statement, and a like reads its member under a share lock. This
-- file runs both races for real: two more database sessions (dblink), the
-- first left uncommitted while the second starts.
--
-- MESITA-5635 — and the recount gives up rather than wait: with a write in
-- flight on either table it ends with a lock timeout (55P03) in seconds and
-- leaves no lock behind for the next write to queue on.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so the fixtures are committed and deleted at the
-- end (and at the start, for a run that died halfway). Every id ends in 5587
-- and starts 00000000-0000-4000-8001 (place_like_counts.test.sql uses 8000).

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
    raise exception 'place_like_counts_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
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
  delete from public.place_activity where place_id = '00000000-0000-4000-8001-000000015587';
  delete from public.places where id = '00000000-0000-4000-8001-000000015587';
  delete from public.consumers where id in ('00000000-0000-4000-8001-0000000a5587', '00000000-0000-4000-8001-0000000b5587');
  delete from auth.users where id in ('00000000-0000-4000-8001-0000000a5587', '00000000-0000-4000-8001-0000000b5587');
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One guest's like of the place, as text.
create function pg_temp.like_by(p_guest text) returns text language sql as $$
  select format(
    $q$insert into public.place_activity (consumer_id, place_id, kind)
       values (%L, '00000000-0000-4000-8001-000000015587', 'saved')$q$, p_guest);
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

create function pg_temp.stored() returns integer language sql as $$
  select coalesce((select likes from public.place_like_counts
                    where place_id = '00000000-0000-4000-8001-000000015587'), 0);
$$;

select plan(16);

select pg_temp.sweep();

insert into auth.users (id) values ('00000000-0000-4000-8001-0000000a5587'), ('00000000-0000-4000-8001-0000000b5587');
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8001-0000000a5587', 'Ana', 1990),
  ('00000000-0000-4000-8001-0000000b5587', 'Beto', 1985);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8001-000000015587', 'mesita-5587-race', 'active', 'ready', 'MXN', 'Two At Once');

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ Ana likes and has not committed; Beto likes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$
begin
  perform extensions.dblink_exec('race_a', 'begin');
  perform extensions.dblink_exec('race_a', pg_temp.like_by('00000000-0000-4000-8001-0000000a5587'));
end;
$$;
select is(pg_temp.stored(), 0,
  'no other session sees Ana''s like yet: a count read and then written would lose one of the two');

do $$
begin
  perform extensions.dblink_send_query('race_b', pg_temp.like_by('00000000-0000-4000-8001-0000000b5587'));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'Beto''s like, started while Ana''s is in flight, waits on the place''s count');
select is(extensions.dblink_is_busy('race_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select r from extensions.dblink_get_result('race_b') as t(r text)),
  'INSERT 0 1', 'once Ana commits, Beto''s like goes through');
select is(pg_temp.stored(), 2, 'and both likes count');
-- MESITA-5601: the stored top three is recomputed by each like. Beto's, which
-- waited, must read the likes afresh and seat Ana too.
select is(
  (select cardinality(consumer_ids) from public.place_like_preview
    where place_id = '00000000-0000-4000-8001-000000015587'),
  2, 'and the place''s stored likes preview seats both, not only the one that committed last');

-- ━━━ Ana goes private and has not committed; her like lands ━━━━━━━━━━━━━━━━━

delete from public.place_activity
 where consumer_id = '00000000-0000-4000-8001-0000000a5587' and kind = 'saved';
-- A fresh session for B: the old one still holds the first answer's tail.
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
truncate race_b;
insert into race_b select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

do $$
begin
  perform extensions.dblink_exec('race_a', 'begin');
  perform extensions.dblink_exec('race_a',
    $q$update public.consumers set social_private = true where id = '00000000-0000-4000-8001-0000000a5587'$q$);
  perform extensions.dblink_send_query('race_b', pg_temp.like_by('00000000-0000-4000-8001-0000000a5587'));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'a like started while its member''s level is changing waits for the change');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select r from extensions.dblink_get_result('race_b') as t(r text)),
  'INSERT 0 1', 'once the change commits, the like goes through');
select is(pg_temp.stored(), 1, 'and is not counted: Ana is private now, only Beto''s like shows');
select is(
  (select max(total)::int from public.place_recent_likers(array['00000000-0000-4000-8001-000000015587']::uuid[])),
  1, 'the same total place_recent_likers answers');

-- ━━━ The recount gives up rather than wait (MESITA-5635) ━━━━━━━━━━━━━━━━━━━━
-- A sign-up or a profile write in flight holds consumers the way race_a does
-- here. B gives up after 5 seconds itself, so a lock left behind fails the
-- test instead of hanging it.

do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
  perform extensions.dblink_exec('race_b', $q$set lock_timeout = '5s'$q$);
  perform extensions.dblink_exec('race_a', 'begin');
  perform extensions.dblink_exec('race_a', 'lock table public.consumers in row exclusive mode');
end;
$$;
create temp table recount_try as select clock_timestamp() as started;

select throws_ok(
  'select public.place_like_counts_recount()', '55P03', null,
  'with a write in flight on consumers the recount ends with a lock timeout');
select cmp_ok(
  (select clock_timestamp() - started from recount_try), '<', interval '10 seconds',
  'within seconds');
select is(
  extensions.dblink_exec('race_b',
    $q$update public.place_activity set created_at = now()
        where consumer_id = '00000000-0000-4000-8001-0000000b5587' and kind = 'saved'$q$),
  'UPDATE 1', 'and a like that comes after it goes straight through: it left no lock behind');

-- The same with a like in flight: the recount holds consumers by then, and
-- lets go of it when it gives up on place_activity.
do $$
begin
  perform extensions.dblink_exec('race_a', 'commit');
  perform extensions.dblink_exec('race_a', 'begin');
  perform extensions.dblink_exec('race_a', 'lock table public.place_activity in row exclusive mode');
end;
$$;
select throws_ok(
  'select public.place_like_counts_recount()', '55P03', null,
  'with a like in flight the recount ends with a lock timeout too');
select is(
  extensions.dblink_exec('race_b',
    $q$update public.consumers set first_name = 'Beto' where id = '00000000-0000-4000-8001-0000000b5587'$q$),
  'UPDATE 1', 'and a profile write that comes after it goes straight through');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select lives_ok(
  'select public.place_like_counts_recount()',
  'with nothing in its way the recount runs');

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
