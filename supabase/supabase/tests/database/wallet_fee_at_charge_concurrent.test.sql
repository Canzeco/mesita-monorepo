-- MESITA-5610 (money) — the fee's stamp and the PaymentIntent, at the same
-- moment, never leave a purchase saying one thing over a charge that did the
-- other.
--
-- Two tries of one tap can read money_config.collect_fee differently
-- (MESITA-5608). One marks the purchase's rows 'application_fee'
-- (markPurchaseFeeAtCharge) on its way to a charge with the fee; the other is
-- already naming the PaymentIntent of a charge without it (openPurchasePi).
-- Both are one UPDATE over the same rows, the lead and its basket followers,
-- sent as the service role. Two real sessions (dblink) send them here:
--   · the mark first: the PaymentIntent waits, then is named on marked rows;
--   · the PaymentIntent first: the mark waits, then writes NOTHING and says
--     so (0 rows), which is how the Edge Function learns its mark failed and
--     charges nothing (fee.ts, chargeFeeParams: fee_mark_failed);
--   · two marks: both land, the row is marked once, its amount untouched;
--   · a basket is never half marked: both rows or neither.
-- Each order is run with the first statement held open inside its
-- transaction, so the second is seen WAITING, and then six times with both
-- sent at once.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5610. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The stamp itself, row by row, is in wallet_fee_at_charge.test.sql.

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
    raise exception 'wallet_fee_at_charge_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025610';
begin
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5610';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5610';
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
      perform dblink_connect('probe5610', c);
      perform dblink_disconnect('probe5610');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(13);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025610', 'mesita-5610-stamp-race', 'active', 'generating', 'MXN', 'Fee Stamp Race Probe');
update public.place_google set google_name = 'Fee Stamp Race Probe' where place_id = '00000000-0000-4000-8000-000000025610';

-- Guest n; its purchase (a basket's lead) carries the same id, the basket's follower its own.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5610')::uuid; $$;
create function pg_temp.follower(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '5610')::uuid; $$;
-- A new guest with an opening MX$200 voucher and its stored MX$10 fee, not
-- marked; with p_basket, an MX$1,000 follower with a stored MX$50 fee too.
create function pg_temp.opening(p_n integer, p_basket boolean default false) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents)
  values (g, g, '00000000-0000-4000-8000-000000025610', 20000, 'mxn', 'opening', 'acct_test_5610c', 'voucher_200', 2000, 1000);
  if p_basket then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, basket_lead_id)
    values (pg_temp.follower(p_n), g, '00000000-0000-4000-8000-000000025610', 100000, 'mxn', 'opening', 'acct_test_5610c',
            'voucher_1000', 20000, 5000, g);
  end if;
  return g;
end $$;

-- ── The two statements, as text another session runs; each answers how many rows it wrote ──
-- markPurchaseFeeAtCharge (_shared/wallet/purchases.ts).
create function pg_temp.mark(p_n integer) returns text language sql as $$
  select format(
    'with u as (update public.wallet_purchases set fee_collected = ''application_fee'', updated_at = now()'
    || ' where (id = %1$L or basket_lead_id = %1$L) and status = ''opening'' and stripe_payment_intent_id is null'
    || ' returning id) select count(*)::integer from u', pg_temp.guest(p_n)); $$;
-- openPurchasePi (the same file).
create function pg_temp.name_pi(p_n integer) returns text language sql as $$
  select format(
    'with u as (update public.wallet_purchases set status = ''open'', stripe_payment_intent_id = %2$L, updated_at = now()'
    || ' where (id = %1$L or basket_lead_id = %1$L) and status = ''opening'' and stripe_payment_intent_id is null'
    || ' and stripe_checkout_session_id is null returning id) select count(*)::integer from u',
    pg_temp.guest(p_n), 'pi_test_5610c_' || p_n); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5610', 'b5610'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
-- Both sessions act as the role the Edge Functions write with.
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5610', 'b5610'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
    perform dblink_exec(c, 'set role service_role');
  end loop;
end $$;

-- The first statement runs and stays open in its transaction; the second is
-- sent and must wait; the first commits; the second answers.
create function pg_temp.race(p_first text, p_second text) returns jsonb language plpgsql as $$
declare
  a integer;
  b integer;
  v_busy integer;
  v_pid integer;
  v_until timestamptz;
  v_locked boolean;
begin
  perform pg_temp.dial();
  perform dblink_exec('a5610', 'begin');
  select r into a from dblink('a5610', p_first) as t(r integer);
  select pid into v_pid from dblink('b5610', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5610', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5610');
  perform dblink_exec('a5610', 'commit');
  select r into b from dblink_get_result('b5610') as t(r integer);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_locked and v_busy = 1);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
-- Both sent at the same moment, the mark or the PaymentIntent a hair ahead.
create function pg_temp.at_once(p_mark text, p_name text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a integer;
  b integer;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b5610', p_name);
    perform dblink_send_query('a5610', p_mark);
  else
    perform dblink_send_query('a5610', p_mark);
    perform dblink_send_query('b5610', p_name);
  end if;
  select r into a from dblink_get_result('a5610') as t(r integer);
  select r into b from dblink_get_result('b5610') as t(r integer);
  perform pg_temp.hang_up();
  return jsonb_build_object('marked', a, 'named', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a row stands: status|fee_collected|fee|PaymentIntent.
create function pg_temp.row_stands(p_id uuid) returns text language sql as $$
  select concat_ws('|', status, fee_collected, application_fee_cents, coalesce(stripe_payment_intent_id, 'no pi'))
    from public.wallet_purchases where id = p_id; $$;
create function pg_temp.stands(p_n integer) returns text language sql as $$
  select pg_temp.row_stands(pg_temp.guest(p_n)); $$;
create function pg_temp.basket_stands(p_n integer) returns text language sql as $$
  select pg_temp.row_stands(pg_temp.guest(p_n)) || ' · ' || pg_temp.row_stands(pg_temp.follower(p_n)); $$;
-- What a race said: rows the first wrote > rows the second wrote, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', p->>'first', '>', p->>'second',
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.opening(g) from generate_series(1, 3) g;
insert into s (n, id) select 4, pg_temp.opening(4, true);

-- ── The mark first: the PaymentIntent waits, and is named on a marked row ──
update s set r = pg_temp.race(pg_temp.mark(1), pg_temp.name_pi(1)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), '1 > 1 waited',
  'a mark in flight: naming the PaymentIntent waits for it, then lands');
select is(pg_temp.stands(1), 'open|application_fee|1000|pi_test_5610c_1',
  'the row is open and marked, its amount untouched');

-- ── The PaymentIntent first: the mark waits, then writes nothing and says so ──
update s set r = pg_temp.race(pg_temp.name_pi(2), pg_temp.mark(2)) where n = 2;
select is((select pg_temp.said(r) from s where n = 2), '1 > 0 waited',
  'a PaymentIntent being named: the mark waits for it, then writes no row');
select is(pg_temp.stands(2), 'open|invoice|1000|pi_test_5610c_2',
  'the charge made without the fee keeps a row that says so: the late mark did not land');

-- ── Two marks: the row is marked once ──
update s set r = pg_temp.race(pg_temp.mark(3), pg_temp.mark(3)) where n = 3;
select is((select pg_temp.said(r) from s where n = 3), '1 > 1 waited',
  'two tries mark the same purchase: the second waits, then marks it again');
select is(pg_temp.stands(3), 'opening|application_fee|1000|no pi',
  'marked, still opening, the amount untouched');

-- ── A basket, the PaymentIntent first: neither row is marked ──
update s set r = pg_temp.race(pg_temp.name_pi(4), pg_temp.mark(4)) where n = 4;
select is((select pg_temp.said(r) from s where n = 4), '2 > 0 waited',
  'a basket''s PaymentIntent being named on both rows: the mark waits, then writes neither');
select is(pg_temp.basket_stands(4),
  'open|invoice|1000|pi_test_5610c_4 · open|invoice|5000|pi_test_5610c_4',
  'the basket is whole: both rows open, neither marked');

-- ── Both sent at the same moment, six single purchases ──
create temp table f (n integer primary key, id uuid, r jsonb);
insert into f (n, id) select g, pg_temp.opening(g) from generate_series(5, 10) g;
update f set r = pg_temp.at_once(pg_temp.mark(n), pg_temp.name_pi(n), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from f), null,
  'a mark and a PaymentIntent at the same moment, six purchases: neither statement fails');
select is(
  (select array_agg(n || ': ' || r::text || ' ' || pg_temp.stands(n) order by n) from f
    where (r->>'named')::integer is distinct from 1
       or pg_temp.stands(n) is distinct from
          format('open|%s|1000|pi_test_5610c_%s', case (r->>'marked')::integer when 1 then 'application_fee' else 'invoice' end, n)),
  null,
  'every purchase is open with its PaymentIntent, and marked exactly when the mark said it wrote the row');

-- ── Both sent at the same moment, six baskets ──
create temp table h (n integer primary key, id uuid, r jsonb);
insert into h (n, id) select g, pg_temp.opening(g, true) from generate_series(11, 16) g;
update h set r = pg_temp.at_once(pg_temp.mark(n), pg_temp.name_pi(n), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from h), null,
  'a mark and a PaymentIntent at the same moment, six baskets: neither statement fails');
select is(
  (select array_agg(n || ': ' || r::text || ' ' || pg_temp.basket_stands(n) order by n) from h
    where (r->>'named')::integer is distinct from 2
       or (r->>'marked')::integer not in (0, 2)
       or pg_temp.basket_stands(n) is distinct from
          format('open|%1$s|1000|pi_test_5610c_%2$s · open|%1$s|5000|pi_test_5610c_%2$s',
                 case (r->>'marked')::integer when 2 then 'application_fee' else 'invoice' end, n)),
  null,
  'every basket is whole: both rows open with the PaymentIntent, both marked or neither, as the mark said');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025610')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5610')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5610')
  + (select count(*)::integer from public.wallet_purchases where stripe_account_id = 'acct_test_5610c'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
