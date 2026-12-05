-- MESITA-5621 — two senders at once for one notification row: one takes the
-- try, the other takes nothing. The outcome's own run and a device registering
-- at the same moment are two such senders; before this the second one read
-- "not sent" and pushed again. This file runs the race for real: two more
-- database sessions (dblink), the first left uncommitted while the second
-- starts. Once for the first try (no row yet) and once for a later try (the
-- row exists and its claim was given back).
--
-- MESITA-5723 — the senders call the one claim for every event,
-- consumer_push_event_claim(notification, event type, subject).
--
-- MESITA-5638 — the send is keyed by the notification, not by the reservation
-- and outcome: two senders at once for two notifications of one reservation
-- (two counter-offers) both take their try, and neither waits for the other.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so what they write is committed and deleted at the
-- end (and at the start, for a run that died halfway). The one reservation id
-- is 00000000-0000-4000-8003-000000005621 and its notifications are
-- 00000000-0000-4000-8013-000000015621 and …25621. A send belongs to its
-- notification row (MESITA-5853), so the two rows exist, with their guest
-- 00000000-0000-4000-8000-0000000a5621; deleting the guest takes all of it.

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
    raise exception 'consumer_push_send_claim_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

-- The guest goes, and with them their notification rows and those rows' sends.
create function pg_temp.sweep() returns void language sql as $$
  delete from public.consumer_push_sends
   where reservation_id = '00000000-0000-4000-8003-000000005621'
      or subject_id = '00000000-0000-4000-8003-000000005621';
  delete from auth.users where id = '00000000-0000-4000-8000-0000000a5621';
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One sender asking for the try for the first notification, as text.
create function pg_temp.claim() returns text language sql as $$
  select $q$select public.consumer_push_event_claim('00000000-0000-4000-8013-000000015621'::uuid, 'reservation_needs_answer', '00000000-0000-4000-8003-000000005621'::uuid)$q$;
$$;

-- A sender asking for the try for a second notification with the same outcome
-- on the same reservation.
create function pg_temp.claim_second() returns text language sql as $$
  select $q$select public.consumer_push_event_claim('00000000-0000-4000-8013-000000025621'::uuid, 'reservation_needs_answer', '00000000-0000-4000-8003-000000005621'::uuid)$q$;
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

create function pg_temp.tries() returns integer language sql as $$
  select coalesce((select attempts from public.consumer_push_sends
                    where notification_id = '00000000-0000-4000-8013-000000015621'), 0);
$$;

select plan(14);

select pg_temp.sweep();

-- The guest and the two Me › Notifications rows the senders hold a push for:
-- two counter-offers on one reservation. Committed, so the other sessions see them.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5621');
insert into public.consumers (id, first_name, birth_year)
values ('00000000-0000-4000-8000-0000000a5621', 'Ana', 1990);
insert into public.consumer_notifications (id, consumer_id, kind, payload) values
  ('00000000-0000-4000-8013-000000015621', '00000000-0000-4000-8000-0000000a5621', 'reservation',
   jsonb_build_object('reservation_id', '00000000-0000-4000-8003-000000005621', 'outcome', 'counter_offer')),
  ('00000000-0000-4000-8013-000000025621', '00000000-0000-4000-8000-0000000a5621', 'reservation',
   jsonb_build_object('reservation_id', '00000000-0000-4000-8003-000000005621', 'outcome', 'counter_offer'));

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ The first try: A claims and has not committed; B claims ━━━━━━━━━━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r from extensions.dblink('race_a', pg_temp.claim()) as t(r boolean)),
  true, 'the first sender takes the try');
select is(pg_temp.tries(), 0,
  'no other session sees it yet: a sender that read the row and then wrote it would send too');

do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.claim()); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second sender, started while the first is in flight, waits on the same notification');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select r from extensions.dblink_get_result('race_b') as t(r boolean)),
  false, 'once the first commits, the second takes nothing: it sends no push');
select is(pg_temp.tries(), 1, 'and one try was used, not two');

-- ━━━ A later try: Expo refused the first, the claim was given back ━━━━━━━━━━━━

update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8013-000000015621';
-- A fresh session for B: the old one still holds the first answer's tail.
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
  (select r from extensions.dblink('race_a', pg_temp.claim()) as t(r boolean)),
  true, 'the claim given back is taken by the next sender');

do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.claim()); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'a sender started while that one is in flight waits on the row');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select r from extensions.dblink_get_result('race_b') as t(r boolean)),
  false, 'and takes nothing once it sees the claim');
select is(pg_temp.tries(), 2, 'the second try was counted once');
select ok(
  (select claimed_at is not null and sent_at is null from public.consumer_push_sends
    where notification_id = '00000000-0000-4000-8013-000000015621'),
  'and the row is held by the sender that took it');

-- ━━━ Two counter-offers on one reservation, two senders at once (MESITA-5638) ━

update public.consumer_push_sends set claimed_at = null
 where notification_id = '00000000-0000-4000-8013-000000015621';
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r from extensions.dblink('race_a', pg_temp.claim()) as t(r boolean)),
  true, 'the sender of the first counter-offer takes its try and has not committed');
-- Asked and answered in one call: had it waited on the first sender's row,
-- this would hang until the statement timeout.
do $$ begin perform extensions.dblink_exec('race_b', $q$set statement_timeout = '10s'$q$); end; $$;
select is(
  (select r from extensions.dblink('race_b', pg_temp.claim_second()) as t(r boolean)),
  true, 'the sender of the second counter-offer takes its own try without waiting for the first');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select count(*)::integer from public.consumer_push_sends
    where subject_id = '00000000-0000-4000-8003-000000005621' and event_type = 'reservation_needs_answer'
      and claimed_at is not null),
  2, 'two sends for the two offers, each held by its sender');
select is(
  (select attempts from public.consumer_push_sends
    where notification_id = '00000000-0000-4000-8013-000000025621'),
  1, 'and the second used one try');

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
