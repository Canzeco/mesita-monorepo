-- MESITA-5809 (money) — two paths pay one bill at the same moment (the
-- guest's Pay and the waiter's Receive): the guest gets exactly one bill_paid
-- row.
--
-- Two real sessions (dblink):
--   · Pay held open in its transaction while Receive is sent: Receive waits
--     on the bill's locks, then pays it; one row;
--   · Receive held open while Pay is sent: the same, the other way;
--   · Pay and Receive sent at once on six bills: each bill paid once, one
--     row each, with the amount to the cent.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5809. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The row itself, field by field, is in bill_paid_notification.test.sql.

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
    raise exception 'bill_paid_notification_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025809';
begin
  delete from public.consumer_notifications where consumer_id::text like '00000000-0000-4000-8000-00009___5809';
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_payments where place_id = p;
  delete from public.pay_bills where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5809';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5809';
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
      perform dblink_connect('probe5809', c);
      perform dblink_disconnect('probe5809');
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
  ('00000000-0000-4000-8000-000000025809', 'mesita-5809-bill-paid-race', 'active', 'generating', 'MXN', 'Bill Paid Race Probe');
update public.place_google set google_name = 'Bill Paid Race Probe' where place_id = '00000000-0000-4000-8000-000000025809';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5809')::uuid; $$;
-- A new guest with MX$220 of credit and a sent bill of MX$123.45 with an MX$5 tip.
create function pg_temp.sent(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  p uuid := '00000000-0000-4000-8000-000000025809';
  h text := repeat(md5('qr5809c-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, p, 20000, 'mxn', 'open', 'acct_test_5809c', 'voucher_200', 2000, 1000, 'cs_test_5809c_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5809c_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, p, 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, p, 0, 12345, 500, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.pay(p_n integer, p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_accept(%L, %L, 1, %L)', p_bill, pg_temp.guest(p_n), repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_receive(%L, %L, 1, %L)', p_bill, '00000000-0000-4000-8000-000000025809', repeat('e', 64)); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5809', 'b5809'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5809', 'b5809'] loop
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
  perform dblink_exec('a5809', 'begin');
  select r into a from dblink('a5809', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5809', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5809', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5809');
  perform dblink_exec('a5809', 'commit');
  select r into b from dblink_get_result('b5809') as t(r jsonb);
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
    perform dblink_send_query('b5809', p_other);
    perform dblink_send_query('a5809', p_one);
  else
    perform dblink_send_query('a5809', p_one);
    perform dblink_send_query('b5809', p_other);
  end if;
  select r into a from dblink_get_result('a5809') as t(r jsonb);
  select r into b from dblink_get_result('b5809') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a bill stands and what the guest was told:
-- status|bill_paid rows|their amount|their credit part.
create function pg_temp.told(p_bill uuid) returns text language sql as $$
  select concat_ws('|', b.status,
    (select count(*) from public.consumer_notifications n where n.kind = 'bill_paid' and n.payload ->> 'key' = b.id::text),
    (select coalesce(max(n.payload ->> 'amount_cents'), '-') from public.consumer_notifications n
      where n.kind = 'bill_paid' and n.payload ->> 'key' = b.id::text),
    (select coalesce(max(n.payload ->> 'credit_cents'), '-') from public.consumer_notifications n
      where n.kind = 'bill_paid' and n.payload ->> 'key' = b.id::text))
  from public.pay_bills b where b.id = p_bill; $$;
-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', coalesce(p->'first'->>'outcome', p->'first'->>'code'), '>',
              coalesce(p->'second'->>'outcome', p->'second'->>'code'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.sent(g) from generate_series(1, 2) g;

-- ── Pay in flight, Receive waits: one row ──
update s set r = pg_temp.race(pg_temp.pay(1, id), pg_temp.take(id)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'accepted > paid waited', 'Pay in flight: Receive waits for it, then pays the bill');
select is((select pg_temp.told(id) from s where n = 1), 'paid|1|12845|12345', 'the guest is told once: MX$128.45, MX$123.45 of it credits');

-- ── Receive in flight before the guest paid: refused (MESITA-7096) ──
update s set r = pg_temp.race(pg_temp.take(id), pg_temp.pay(2, id)) where n = 2;
select is((select pg_temp.said(r) || ' ' || (r->'second'->>'status') from s where n = 2), 'not_accepted > accepted waited due',
  'Receive in flight is refused: Pay waits for it, then holds the bill');
select is((select pg_temp.told(id) from s where n = 2), 'accepted|0|-|-', 'nobody is told yet');
update s set r = pg_temp.race(pg_temp.take(id), pg_temp.take(id)) where n = 2;
select is((select pg_temp.told(id) from s where n = 2), 'paid|1|12845|12345', 'two Receives pay it once, and the guest is told once');

-- ── Pay and Receive at the same moment, six bills ──
create temp table f (n integer primary key, id uuid, r jsonb);
insert into f (n, id) select g, pg_temp.sent(g) from generate_series(3, 8) g;
update f set r = pg_temp.at_once(pg_temp.pay(n, id), pg_temp.take(id), n % 2 = 0);
-- A Receive that got there first was refused: the waiter taps it now.
select pg_temp.race(pg_temp.take(id), pg_temp.take(id)) from f;
select is((select string_agg(distinct r->>'error', ' · ') from f), null, 'Pay and Receive at the same moment, six bills: no call fails');
select is((select array_agg(distinct pg_temp.told(id)) from f), array['paid|1|12845|12345'],
  'every bill is paid once and its guest told once, to the cent');
select is(
  (select count(*)::integer from public.consumer_notifications
    where kind = 'bill_paid' and consumer_id::text like '00000000-0000-4000-8000-00009___5809'),
  (select count(*)::integer from public.pay_bills where place_id = '00000000-0000-4000-8000-000000025809' and status = 'paid'),
  'one bill_paid row per paid bill at the place');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025809')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5809')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5809')
  + (select count(*)::integer from public.pay_bills where place_id = '00000000-0000-4000-8000-000000025809'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
