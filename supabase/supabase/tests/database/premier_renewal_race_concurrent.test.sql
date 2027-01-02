-- MESITA-5893 — two paid Premier renewals for one place, settled at the same
-- moment in two database sessions (dblink): the first left uncommitted while
-- the second starts, so the second waits on the place lock and then decides
-- on what the first committed. Money: the place's queue holds a running year
-- and one renewal, so the second is refused cap_reached (and refunded), and
-- replaying either settle on the same purchase id writes no day twice.
--
-- NOT wrapped in begin/rollback: the other sessions only see committed rows,
-- so what they write is committed and deleted at the end (and at the start,
-- for a run that died halfway). The guest is
-- 00000000-0000-4000-8000-0000000a5893; the place …000000589301; the two
-- renewals …0000000b5893 and …0000000c5893.

-- ── Local stack only (MESITA-5593) ──
-- This file commits rows, so it must never run on production. It stops here,
-- before it creates anything, unless BOTH are true of the server:
--   · it does not serve TLS (`ssl` is off). The local stack's Postgres has no
--     certificate; the cloud project's always has one;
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
    raise exception 'premier_renewal_race_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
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
  delete from public.place_manual_premier
   where place_id = '00000000-0000-4000-8000-000000589301';
  delete from public.premier_refill_purchases
   where id in ('00000000-0000-4000-8000-0000000b5893', '00000000-0000-4000-8000-0000000c5893');
  delete from public.places
   where id = '00000000-0000-4000-8000-000000589301';
  delete from auth.users where id = '00000000-0000-4000-8000-0000000a5893';
$$;

-- The other sessions reach this same server by the address this one came in
-- on. postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

create function pg_temp.settle(p_id text, p_intent text) returns text language sql as $$
  select format($q$select public.premier_refill_settle(%L, %L)$q$, p_id, p_intent);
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

-- A fresh session B (the last one may still hold an answer's tail).
create function pg_temp.fresh_b() returns void language plpgsql as $$
begin
  if 'race_b' = any (coalesce(extensions.dblink_get_connections(), '{}')) then
    perform extensions.dblink_disconnect('race_b');
  end if;
  perform extensions.dblink_connect('race_b', pg_temp.conn());
  truncate race_b;
  insert into race_b select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);
end;
$$;

-- Running or queued rows of days at the place.
create function pg_temp.live_rows() returns integer language sql as $$
  select count(*)::int from public.place_manual_premier
   where place_id = '00000000-0000-4000-8000-000000589301' and ends_at > now() and ends_at > starts_at;
$$;

select plan(8);

select pg_temp.sweep();

-- The guest, a place with 30 days of Premier (Mesita's own grant), and two
-- paid renewals of a year each. Committed, so the other sessions see them.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5893');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5893');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000589301', 'mesita-589301-probe', 'active', 'ready', 'USD', 'Race Probe One');
update public.place_google set google_name = 'Race Probe' where place_id = '00000000-0000-4000-8000-000000589301';
select public.premier_add_days('00000000-0000-4000-8000-000000589301', 1::smallint, 30, 'admin', 'test', 'seed:5893:1');
insert into public.premier_refill_purchases
  (id, consumer_id, place_id, tier, kind, days, amount_cents, status, paid_at, stripe_checkout_session_id, stripe_payment_intent_id) values
  ('00000000-0000-4000-8000-0000000b5893', '00000000-0000-4000-8000-0000000a5893',
   '00000000-0000-4000-8000-000000589301', 1, 'renew', 365, 20000, 'paid', now(), 'cs_test_5893_b', 'pi_test_5893_b'),
  ('00000000-0000-4000-8000-0000000c5893', '00000000-0000-4000-8000-0000000a5893',
   '00000000-0000-4000-8000-000000589301', 1, 'renew', 365, 20000, 'paid', now(), 'cs_test_5893_c', 'pi_test_5893_c');

create temp table race_b (pid integer);
do $$ begin perform extensions.dblink_connect('race_a', pg_temp.conn()); end; $$;

-- ━━━ Two renewals at once: one is granted, one refused ━━━

select pg_temp.fresh_b();
do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'outcome' from extensions.dblink('race_a', pg_temp.settle('00000000-0000-4000-8000-0000000b5893', 'pi_test_5893_b')) as t(r jsonb)),
  'granted', 'the first renewal settles and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.settle('00000000-0000-4000-8000-0000000c5893', 'pi_test_5893_c')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second, settled while the first is in flight, waits on the place');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select r ->> 'outcome' || ':' || (r ->> 'code') from extensions.dblink_get_result('race_b') as t(r jsonb)),
  'refused:cap_reached', 'once the first commits, the second is refused cap_reached');
select is(pg_temp.live_rows(), 2, 'the place holds its 30 days and one renewal');
select ok(
  (select status = 'paid' and refusal_code = 'cap_reached'
     from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000c5893'),
  'the refused renewal stays paid with its code, for the refund');

-- Replays on the same purchase ids change nothing.
select is(
  (select r ->> 'outcome' || ':' || (r ->> 'replayed') from public.premier_refill_settle('00000000-0000-4000-8000-0000000b5893', 'pi_test_5893_b') r),
  'granted:true', 'settling the first again is a replay');
select is(
  (select r ->> 'outcome' || ':' || (r ->> 'replayed') from public.premier_refill_settle('00000000-0000-4000-8000-0000000c5893', 'pi_test_5893_c') r),
  'refused:true', 'settling the refused one again answers its refusal');
select is(pg_temp.live_rows(), 2, 'after the replays the place holds the same days');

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
