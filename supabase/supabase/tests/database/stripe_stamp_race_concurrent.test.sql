-- MESITA-5874 — the once-only claims a Stripe event races, run for real: two
-- more database sessions (dblink), the first left uncommitted while the
-- second starts, so the second waits on the row and then decides on what
-- the first committed. platform-events.test.ts shows the same with an
-- in-memory ledger; this is Postgres itself.
--
--   an Upgrade pack   premier_refill_settle (it locks the purchase FOR
--                     UPDATE) against a second settle: the days are written
--                     once; against the refund stamp's conditional UPDATE
--                     (stampRefillPurchase, from the status it read): one
--                     of the two moves the row, never both
--   a paid place add  the create claim (claimCreate: paid → creating, the
--                     place-create move()) against the dispute stamp
--                     (stampFromStripe: paid → disputed): one winner, in
--                     either order, so a disputed row is never created
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so what they write is committed and deleted at the
-- end (and at the start, for a run that died halfway). The guest is
-- 00000000-0000-4000-8000-0000000a5874, the place
-- 00000000-0000-4000-8000-000000587400, the packs …0000000b5874 and
-- …0000000c5874, the place adds …0000000d5874 and …0000000e5874.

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
    raise exception 'stripe_stamp_race_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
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
  delete from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000587400';
  delete from public.premier_refill_purchases
   where id in ('00000000-0000-4000-8000-0000000b5874', '00000000-0000-4000-8000-0000000c5874');
  delete from public.place_creation_payments
   where id in ('00000000-0000-4000-8000-0000000d5874', '00000000-0000-4000-8000-0000000e5874');
  delete from public.places where id = '00000000-0000-4000-8000-000000587400';
  delete from auth.users where id = '00000000-0000-4000-8000-0000000a5874';
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- What the receivers send, as text for the other sessions. Each pack settles
-- with its own intent: stripe_payment_intent_id is unique.
create function pg_temp.settle(p_id text, p_intent text) returns text language sql as $$
  select format($q$select public.premier_refill_settle(%L, %L)$q$, p_id, p_intent);
$$;
-- stampRefillPurchase(purchase read as paid, 'refunded').
create function pg_temp.refund_pack(p_id text) returns text language sql as $$
  select format($q$update public.premier_refill_purchases
                      set status = 'refunded', refusal_code = coalesce(refusal_code, 'refunded_in_stripe'), updated_at = now()
                    where id = %L and status = 'paid' returning id$q$, p_id);
$$;
-- claimCreate: paid → creating, the one create claim.
create function pg_temp.claim_create(p_id text) returns text language sql as $$
  select format($q$update public.place_creation_payments
                      set status = 'creating', claimed_at = now(), updated_at = now()
                    where id = %L and status = 'paid' returning id$q$, p_id);
$$;
-- stampFromStripe(row read as paid, 'disputed').
create function pg_temp.dispute_add(p_id text) returns text language sql as $$
  select format($q$update public.place_creation_payments
                      set status = 'disputed', updated_at = now()
                    where id = %L and status = 'paid' returning id$q$, p_id);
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

create function pg_temp.pack_days(p_id text) returns integer language sql as $$
  select count(*)::int from public.place_manual_premier
   where place_id = '00000000-0000-4000-8000-000000587400' and request_id = 'purchase:' || p_id;
$$;

select plan(15);

select pg_temp.sweep();

-- The guest, the place, two packs (one open, one paid) and two paid place
-- adds. Committed, so the other sessions see them.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5874');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5874');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000587400', 'mesita-587400-probe', 'active', 'ready', 'USD', 'Race Probe');
update public.place_google set google_name = 'Race Probe' where place_id = '00000000-0000-4000-8000-000000587400';
insert into public.premier_refill_purchases
  (id, consumer_id, place_id, tier, days, amount_cents, status, paid_at, stripe_checkout_session_id, stripe_payment_intent_id) values
  ('00000000-0000-4000-8000-0000000b5874', '00000000-0000-4000-8000-0000000a5874',
   '00000000-0000-4000-8000-000000587400', 1, 30, 9900, 'open', null, 'cs_test_5874_b', null),
  ('00000000-0000-4000-8000-0000000c5874', '00000000-0000-4000-8000-0000000a5874',
   '00000000-0000-4000-8000-000000587400', 1, 30, 9900, 'paid', now(), 'cs_test_5874_c', 'pi_test_5874_c');
insert into public.place_creation_payments
  (id, consumer_id, google_place_id, amount_cents, livemode, status, checkout_session_id, payment_intent_id, paid_at) values
  ('00000000-0000-4000-8000-0000000d5874', '00000000-0000-4000-8000-0000000a5874', 'g_5874_d', 100, false, 'paid',
   'cs_test_5874_d', 'pi_test_5874_d', now()),
  ('00000000-0000-4000-8000-0000000e5874', '00000000-0000-4000-8000-0000000a5874', 'g_5874_e', 100, false, 'paid',
   'cs_test_5874_e', 'pi_test_5874_e', now());

create temp table race_b (pid integer);
do $$ begin perform extensions.dblink_connect('race_a', pg_temp.conn()); end; $$;
select pg_temp.fresh_b();

-- ━━━ Two settles at once on one open pack: the days are written once ━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'outcome' from extensions.dblink('race_a', pg_temp.settle('00000000-0000-4000-8000-0000000b5874', 'pi_test_5874_b')) as t(r jsonb)),
  'granted', 'the first settle grants the pack and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.settle('00000000-0000-4000-8000-0000000b5874', 'pi_test_5874_b')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second settle, started while the first is in flight, waits on the purchase');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select r ->> 'replayed' from extensions.dblink_get_result('race_b') as t(r jsonb)),
  'true', 'once the first commits, the second answers a replay');
select is(pg_temp.pack_days('00000000-0000-4000-8000-0000000b5874'), 1, 'and the pack''s days were written once');

-- ━━━ The settle and a refund at once on one paid pack: one winner ━━━━━━━━━━━

select pg_temp.fresh_b();
do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r ->> 'outcome' from extensions.dblink('race_a', pg_temp.settle('00000000-0000-4000-8000-0000000c5874', 'pi_test_5874_c')) as t(r jsonb)),
  'granted', 'the settle grants the paid pack and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.refund_pack('00000000-0000-4000-8000-0000000c5874')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the refund stamp, read from paid, waits on the purchase the settle holds');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select count(*)::int from extensions.dblink_get_result('race_b') as t(id uuid)),
  0, 'once the settle commits, the stamp from paid moves nothing (the receiver reads the row again)');
select ok(
  (select status = 'granted' from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000c5874')
    and pg_temp.pack_days('00000000-0000-4000-8000-0000000c5874') = 1,
  'the pack is granted, its days written once');

-- ━━━ The create claim and a dispute at once on one paid place add ━━━━━━━━━━━

select pg_temp.fresh_b();
do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select count(*)::int from extensions.dblink('race_a', pg_temp.claim_create('00000000-0000-4000-8000-0000000d5874')) as t(id uuid)),
  1, 'the create claim takes the paid row and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.dispute_add('00000000-0000-4000-8000-0000000d5874')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the dispute stamp, read from paid, waits on the row');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select count(*)::int from extensions.dblink_get_result('race_b') as t(id uuid)),
  0, 'once the claim commits, the stamp moves nothing: one winner, the row is creating');

-- The other order: the dispute first, then the claim.
select pg_temp.fresh_b();
do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select count(*)::int from extensions.dblink('race_a', pg_temp.dispute_add('00000000-0000-4000-8000-0000000e5874')) as t(id uuid)),
  1, 'the dispute stamp takes the other paid row and has not committed');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.claim_create('00000000-0000-4000-8000-0000000e5874')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the create claim, read from paid, waits on the row the dispute holds');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select count(*)::int from extensions.dblink_get_result('race_b') as t(id uuid)),
  0, 'once the dispute commits, the create claim takes nothing: a disputed place add is never created');
select ok(
  (select status = 'creating' from public.place_creation_payments where id = '00000000-0000-4000-8000-0000000d5874')
    and (select status = 'disputed' from public.place_creation_payments where id = '00000000-0000-4000-8000-0000000e5874'),
  'each row moved exactly once, to its winner''s status');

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
