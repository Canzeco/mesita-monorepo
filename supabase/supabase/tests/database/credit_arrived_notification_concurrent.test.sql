-- MESITA-5757 (money) — two settle paths credit one purchase at the same
-- moment (the Connect webhook and the 5-minute cron, or the Wallet read):
-- the guest gets exactly one credit_arrived row.
--
-- Two real sessions (dblink) send wallet_credit_purchase as the service role:
--   · one purchase, the first credit held open in its transaction: the second
--     waits on the purchase's row lock, then answers already_paid; one row;
--   · one purchase, both sent at once, six times: one credited, one
--     already_paid, one row each;
--   · a basket's two rows credited at once by two sessions, six times: one
--     row for the charge, with both rows' amounts counted once.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5757. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The row itself, field by field, is in credit_arrived_notification.test.sql.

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
    raise exception 'credit_arrived_notification_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025757';
begin
  delete from public.consumer_notifications where consumer_id::text like '00000000-0000-4000-8000-00009___5757';
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_purchases where place_id = p and basket_lead_id is not null;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5757';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5757';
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
      perform dblink_connect('probe5757', c);
      perform dblink_disconnect('probe5757');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(9);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025757', 'mesita-5757-arrival-race', 'active', 'generating', 'MXN', 'Arrival Race Probe');
update public.place_google set google_name = 'Arrival Race Probe' where place_id = '00000000-0000-4000-8000-000000025757';

-- Guest n; its purchase (a basket's lead) carries the same id, the follower its own.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5757')::uuid; $$;
create function pg_temp.follower(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '5757')::uuid; $$;
-- A new guest with an open MX$1,000 + MX$150 purchase; with p_basket, an open
-- MX$200 + MX$20 follower too.
create function pg_temp.opened(p_n integer, p_basket boolean default false) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, stripe_payment_intent_id)
  values (g, g, '00000000-0000-4000-8000-000000025757', 100000, 'mxn', 'open', 'acct_test_5757c', 'voucher_1000', 15000,
          'pi_test_5757c_' || p_n);
  if p_basket then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, basket_lead_id, stripe_payment_intent_id)
    values (pg_temp.follower(p_n), g, '00000000-0000-4000-8000-000000025757', 20000, 'mxn', 'open', 'acct_test_5757c',
            'voucher_200', 2000, g, 'pi_test_5757c_' || p_n);
  end if;
  return g;
end $$;

-- The credit as the settle paths send it; answers its outcome.
create function pg_temp.credit(p_id uuid, p_n integer) returns text language sql as $$
  select format(
    'select public.wallet_credit_purchase(%L, %L, now(), now() + interval ''3 hours'') ->> ''outcome''',
    p_id, 'pi_test_5757c_' || p_n); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5757', 'b5757'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5757', 'b5757'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
    perform dblink_exec(c, 'set role service_role');
  end loop;
end $$;

-- The first credit runs and stays open in its transaction; the second is sent
-- and must wait; the first commits; the second answers.
create function pg_temp.race(p_first text, p_second text) returns jsonb language plpgsql as $$
declare
  a text;
  b text;
  v_busy integer;
  v_pid integer;
  v_until timestamptz;
  v_locked boolean;
begin
  perform pg_temp.dial();
  perform dblink_exec('a5757', 'begin');
  select r into a from dblink('a5757', p_first) as t(r text);
  select pid into v_pid from dblink('b5757', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5757', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5757');
  perform dblink_exec('a5757', 'commit');
  select r into b from dblink_get_result('b5757') as t(r text);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_locked and v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment.
create function pg_temp.at_once(p_a text, p_b text) returns jsonb language plpgsql as $$
declare
  a text;
  b text;
begin
  perform pg_temp.dial();
  perform dblink_send_query('a5757', p_a);
  perform dblink_send_query('b5757', p_b);
  select r into a from dblink_get_result('a5757') as t(r text);
  select r into b from dblink_get_result('b5757') as t(r text);
  perform pg_temp.hang_up();
  return jsonb_build_object('a', a, 'b', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- What the guest was told: rows|amount|bonus|purchases counted.
create function pg_temp.told(p_n integer) returns text language sql as $$
  select count(*)::text || '|' || coalesce(max(n.payload ->> 'amount_cents'), '-') || '|'
         || coalesce(max(n.payload ->> 'bonus_cents'), '-') || '|'
         || coalesce(max(jsonb_array_length(n.payload -> 'purchase_ids'))::text, '-')
    from public.consumer_notifications n
   where n.consumer_id = pg_temp.guest(p_n) and n.kind = 'credit_arrived'; $$;

-- ── One purchase, the first credit held open: the second waits, one row ──
create temp table s (n integer primary key, r jsonb);
select pg_temp.opened(1);
insert into s values (1, pg_temp.race(pg_temp.credit(pg_temp.guest(1), 1), pg_temp.credit(pg_temp.guest(1), 1)));
select is((select coalesce('error: ' || (r ->> 'error'), concat_ws(' ', r ->> 'first', '>', r ->> 'second',
                  case when (r ->> 'waited')::boolean then 'waited' else 'did not wait' end)) from s where n = 1),
  'credited > already_paid waited',
  'the webhook''s credit in flight: the cron''s waits for it, then answers already_paid');
select is(pg_temp.told(1), '1|100000|15000|1', 'the guest is told once: MX$1,000, bonus MX$150');

-- ── One purchase, both at once, six times ──
create temp table f (n integer primary key, r jsonb);
select pg_temp.opened(g) from generate_series(2, 7) g;
insert into f select g, pg_temp.at_once(pg_temp.credit(pg_temp.guest(g), g), pg_temp.credit(pg_temp.guest(g), g))
  from generate_series(2, 7) g;
select is((select string_agg(distinct r ->> 'error', ' · ') from f), null,
  'two credits of one purchase at the same moment, six purchases: neither fails');
select is(
  (select array_agg(n || ': ' || r::text order by n) from f
    where array[r ->> 'a', r ->> 'b'] is distinct from array['credited', 'already_paid']
      and array[r ->> 'a', r ->> 'b'] is distinct from array['already_paid', 'credited']),
  null, 'each purchase is credited by exactly one of the two');
select is(
  (select array_agg(n || ': ' || pg_temp.told(n) order by n) from f where pg_temp.told(n) <> '1|100000|15000|1'),
  null, 'and each guest is told exactly once');
select is(
  (select sum(amount_cents)::integer from public.wallet_entries
    where consumer_id in (select pg_temp.guest(g) from generate_series(1, 7) g)),
  7 * 115000, 'the money landed once per purchase');

-- ── A basket's two rows, credited at once by two sessions, six times ──
create temp table h (n integer primary key, r jsonb);
select pg_temp.opened(g, true) from generate_series(11, 16) g;
insert into h select g, pg_temp.at_once(pg_temp.credit(pg_temp.guest(g), g), pg_temp.credit(pg_temp.follower(g), g))
  from generate_series(11, 16) g;
select is((select string_agg(distinct r ->> 'error', ' · ') from h), null,
  'a basket''s two rows credited at the same moment, six baskets: neither fails');
select is(
  (select array_agg(n || ': ' || r::text || ' ' || pg_temp.told(n) order by n) from h
    where r ->> 'a' <> 'credited' or r ->> 'b' <> 'credited' or pg_temp.told(n) <> '1|120000|17000|2'),
  null, 'each basket is one row with both rows counted once: MX$1,200, bonus MX$170');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025757')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5757')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5757')
  + (select count(*)::integer from public.wallet_purchases where stripe_account_id = 'acct_test_5757c'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
