-- MESITA-5609 — two callers at once on one purchase's fee never lose a write.
-- Two real sessions (dblink) meet on one voucher purchase whose charge carried
-- Mesita's fee:
--   · the refund (wallet_refund_purchase, which rewrites the row) and the fee
--     Stripe returned (wallet_fee_returned): both lock the purchase row, so
--     one waits for the other, and afterwards the row holds the refund AND the
--     fee, whichever came first. The refund never writes back the fee it read
--     before the other session recorded one;
--   · two readings of the fee (Mesita's refund door and the Connect receiver,
--     or a retry racing its first delivery): the row ends on the higher one,
--     whichever landed first.
-- Each order is run with the first call held open inside its transaction, so
-- the second is seen WAITING, and then six times with both sent at once.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5609. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The effects, to the cent, are in wallet_fee_returned.test.sql.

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
    raise exception 'wallet_fee_returned_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025609';
begin
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5609';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5609';
end $$;
select pg_temp.clean();

create temp table had as select exists (select 1 from pg_extension where extname = 'dblink') as dblink;
create extension if not exists dblink with schema extensions;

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
      perform dblink_connect('probe5609', c);
      perform dblink_disconnect('probe5609');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(11);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025609', 'mesita-5609-fee-race', 'active', 'generating', 'MXN', 'Fee Race Probe');
update public.place_google set google_name = 'Fee Race Probe' where place_id = '00000000-0000-4000-8000-000000025609';

-- Guest n; its one purchase carries the same id.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5609')::uuid; $$;
-- A new guest with a paid MX$200 voucher (MX$20 bonus) whose charge carried a MX$10 fee.
create function pg_temp.bought(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, fee_collected, stripe_checkout_session_id)
  values (g, g, '00000000-0000-4000-8000-000000025609', 20000, 'mxn', 'open', 'acct_test_5609c', 'voucher_200', 2000, 1000,
          'application_fee', 'cs_test_5609c_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5609c_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  return g;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.refund(p_n integer, p_cents integer) returns text language sql as $$
  select format('select public.wallet_refund_purchase(%L, %s)', pg_temp.guest(p_n), p_cents); $$;
create function pg_temp.fee(p_n integer, p_cents integer) returns text language sql as $$
  select format('select public.wallet_fee_returned(%L, %s)', pg_temp.guest(p_n), p_cents); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5609', 'b5609'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5609', 'b5609'] loop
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
  perform dblink_exec('a5609', 'begin');
  select r into a from dblink('a5609', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5609', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5609', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5609');
  perform dblink_exec('a5609', 'commit');
  select r into b from dblink_get_result('b5609') as t(r jsonb);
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
    perform dblink_send_query('b5609', p_other);
    perform dblink_send_query('a5609', p_one);
  else
    perform dblink_send_query('a5609', p_one);
    perform dblink_send_query('b5609', p_other);
  end if;
  select r into a from dblink_get_result('a5609') as t(r jsonb);
  select r into b from dblink_get_result('b5609') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a purchase stands: status|refunded|fee returned.
create function pg_temp.stands(p_n integer) returns text language sql as $$
  select concat_ws('|', status, refunded_cents, fee_refunded_cents) from public.wallet_purchases where id = pg_temp.guest(p_n); $$;
-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', coalesce(p->'first'->>'outcome', p->'first'->>'code'), '>',
              coalesce(p->'second'->>'outcome', p->'second'->>'code'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.bought(g) from generate_series(1, 3) g;

-- ── The refund first: the fee waits, and is not written over ──
update s set r = pg_temp.race(pg_temp.refund(1, 5000), pg_temp.fee(1, 250)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'applied > recorded waited',
  'a refund in flight: the fee Stripe returned waits for it, then is recorded');
select is(pg_temp.stands(1), 'partly_refunded|5000|250', 'the row holds the refund and the fee');

-- ── The fee first: the refund waits, and keeps it ──
update s set r = pg_temp.race(pg_temp.fee(2, 250), pg_temp.refund(2, 5000)) where n = 2;
select is((select pg_temp.said(r) from s where n = 2), 'recorded > applied waited',
  'the fee in flight: the refund waits for it, then applies');
select is(pg_temp.stands(2), 'partly_refunded|5000|250',
  'the refund read the row after the fee was written: it did not put back the 0 it would have read before');

-- ── Two readings of the fee: the higher one stays ──
update s set r = pg_temp.race(pg_temp.fee(3, 600), pg_temp.fee(3, 250)) where n = 3;
select is((select pg_temp.said(r) from s where n = 3), 'recorded > already_applied waited',
  'a later reading in flight: the older one waits, then changes nothing');
select is(pg_temp.stands(3), 'paid|0|600', 'the row holds the higher reading');

-- ── Both sent at the same moment, six guests each ──
create temp table f (n integer primary key, id uuid, r jsonb);
insert into f (n, id) select g, pg_temp.bought(g) from generate_series(4, 9) g;
update f set r = pg_temp.at_once(pg_temp.refund(n, 5000), pg_temp.fee(n, 250), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from f), null,
  'a refund and the fee Stripe returned at the same moment, six guests: no call fails');
select is((select array_agg(pg_temp.stands(n)) from f where pg_temp.stands(n) <> 'partly_refunded|5000|250'), null,
  'every row holds both the refund and the fee, whichever landed first');

create temp table h (n integer primary key, id uuid, r jsonb);
insert into h (n, id) select g, pg_temp.bought(g) from generate_series(10, 15) g;
update h set r = pg_temp.at_once(pg_temp.fee(n, 250), pg_temp.fee(n, 600), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from h), null,
  'two readings of the fee at the same moment, six guests: no call fails');
select is((select array_agg(pg_temp.stands(n)) from h where pg_temp.stands(n) <> 'paid|0|600'), null,
  'every row ends on the higher reading, whichever landed first');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025609')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5609')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5609')
  + (select count(*)::integer from public.wallet_purchases where stripe_account_id = 'acct_test_5609c'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
