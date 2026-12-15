-- MESITA-5578 — a Pay Bill spend racing the dispute event cannot spend held
-- credit. Two real sessions (dblink) meet on one guest's balance at one
-- place: the guest's Pay (pay_bill_accept, which holds the bill's credit
-- part) and Stripe's charge.dispute.created (wallet_dispute_hold_open).
-- Both take wallet_lock, so one waits for the other:
--   · Pay first: the bill holds its MX$123.45, the dispute holds what is left
--     of the MX$220 (MX$96.55), and the bill still closes with its part;
--   · the dispute first: it holds all MX$220, and Pay is refused with
--     quote_changed (the bill would now take no credit at all).
-- Either way the bill's part plus the dispute's hold is the balance, never
-- more: no cent is both spent and held.
-- Each order is run with the first call held open inside its transaction, so
-- the second is seen WAITING, and then six times with both sent at once.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5578. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The effects, to the cent, are in wallet_dispute_hold.test.sql.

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
    raise exception 'wallet_dispute_hold_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025578';
begin
  delete from public.wallet_dispute_holds where place_id = p;
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_payments where place_id = p;
  delete from public.pay_bills where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5578';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5578';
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
      perform dblink_connect('probe5578', c);
      perform dblink_disconnect('probe5578');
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
  ('00000000-0000-4000-8000-000000025578', 'mesita-5578-hold-race', 'active', 'generating', 'MXN', 'Hold Race Probe');
update public.place_google set google_name = 'Hold Race Probe' where place_id = '00000000-0000-4000-8000-000000025578';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5578')::uuid; $$;
-- A new guest with MX$220 of credit and a sent credits-only bill of MX$123.45.
create function pg_temp.sent(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  p uuid := '00000000-0000-4000-8000-000000025578';
  h text := repeat(md5('qr5578c-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, p, 20000, 'mxn', 'open', 'acct_test_5578c', 'voucher_200', 2000, 1000, 'cs_test_5578c_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5578c_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, p, 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, p, 0, 12345, 500, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.pay(p_n integer, p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_accept(%L, %L, 1, %L)', p_bill, pg_temp.guest(p_n), repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_receive(%L, %L, 1, %L)', p_bill, '00000000-0000-4000-8000-000000025578', repeat('e', 64)); $$;
-- Here, committed at once: the half of a handshake that came before the race.
create function pg_temp.now_do(p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute p_sql into r;
  return r;
end $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5578', 'b5578'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5578', 'b5578'] loop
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
  perform dblink_exec('a5578', 'begin');
  select r into a from dblink('a5578', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5578', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5578', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5578');
  perform dblink_exec('a5578', 'commit');
  select r into b from dblink_get_result('b5578') as t(r jsonb);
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
    perform dblink_send_query('b5578', p_other);
    perform dblink_send_query('a5578', p_one);
  else
    perform dblink_send_query('a5578', p_one);
    perform dblink_send_query('b5578', p_other);
  end if;
  select r into a from dblink_get_result('a5578') as t(r jsonb);
  select r into b from dblink_get_result('b5578') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

create function pg_temp.dispute(p_n integer) returns text language sql as $$
  select format('select public.wallet_dispute_hold_open(%L, %L)', 'dp_5578c_' || p_n, 'pi_test_5578c_' || p_n); $$;

-- How a bill and its guest stand:
-- status|its spends|their sum|its payment rows|available|held|spendable|the dispute's open hold.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select concat_ws('|', b.status,
    (select count(*) from public.wallet_entries e join public.wallet_payments w on w.id = e.payment_id
      where w.bill_id = b.id and e.kind = 'spend'),
    (select coalesce(sum(e.amount_cents), 0) from public.wallet_entries e join public.wallet_payments w on w.id = e.payment_id
      where w.bill_id = b.id and e.kind = 'spend'),
    (select coalesce(string_agg(w.status, ',' order by w.created_at), 'none') from public.wallet_payments w where w.bill_id = b.id),
    v.available_cents, v.held_cents, v.spendable_cents,
    (select coalesce(sum(h.amount_cents), 0) from public.wallet_dispute_holds h
      where h.consumer_id = b.consumer_id and h.place_id = b.place_id and h.status = 'held'))
  from public.pay_bills b
  cross join lateral public.wallet_balance(b.consumer_id, b.place_id, 'mxn', false) v
  where b.id = p_bill; $$;
-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', coalesce(p->'first'->>'outcome', p->'first'->>'code'), '>',
              coalesce(p->'second'->>'outcome', p->'second'->>'code'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.sent(g) from generate_series(1, 2) g;

-- ── Pay first: the dispute holds only what the bill does not ──
update s set r = pg_temp.race(pg_temp.pay(1, id), pg_temp.dispute(1)) where n = 1;
select is((select pg_temp.said(r) || ' ' || (r->'second'->>'held_cents') from s where n = 1), 'accepted > held waited 9655',
  'Pay in flight: the dispute waits for it, then holds what the bill left (MX$96.55 of MX$220)');
select is((select pg_temp.stands(id) from s where n = 1), 'accepted|0|0|open|22000|22000|0|9655',
  'the bill holds MX$123.45, the dispute MX$96.55: all MX$220 is held once, nothing is spendable');
select is((select pg_temp.now_do(pg_temp.take(id))->>'outcome' from s where n = 1), 'paid',
  'the waiter receives: the bill closes with the credit it held before the dispute');
select is((select pg_temp.stands(id) from s where n = 1), 'paid|1|-12345|paid|9655|9655|0|9655',
  'one spend of the bill''s part; what is left is exactly the dispute''s hold, and none of it can be spent');

-- ── The dispute first: Pay finds no credit to take ──
update s set r = pg_temp.race(pg_temp.dispute(2), pg_temp.pay(2, id)) where n = 2;
select is((select pg_temp.said(r) || ' ' || (r->'first'->>'held_cents') from s where n = 2), 'held > quote_changed waited 22000',
  'the dispute in flight holds all MX$220: Pay waits for it and is refused, the quote changed');
select is((select pg_temp.stands(id) from s where n = 2), 'sent|0|0|none|22000|22000|0|22000',
  'nothing was spent or held for the bill: the credit is whole and frozen');
select is(
  (select public.wallet_dispute_hold_close('dp_5578c_2', 'pi_test_5578c_2', 'released') ->> 'outcome'),
  'released', 'the dispute is won');
select is((select pg_temp.stands(id) from s where n = 2), 'sent|0|0|none|22000|0|22000|0', 'and the balance reads as before the dispute');

-- ── Both sent at the same moment, six guests ──
create temp table f (n integer primary key, id uuid, r jsonb, t jsonb);
insert into f (n, id) select g, pg_temp.sent(g) from generate_series(3, 8) g;

update f set r = pg_temp.at_once(pg_temp.pay(n, id), pg_temp.dispute(n), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from f), null, 'Pay and the dispute at the same moment, six guests: no call fails');
select is((select array_agg(pg_temp.stands(id)) from f
            where pg_temp.stands(id) not in ('accepted|0|0|open|22000|22000|0|9655', 'sent|0|0|none|22000|22000|0|22000')),
  null, 'every one is Pay then the hold of the rest, or the hold then a refused Pay: the bill''s part plus the hold is the balance');

-- The bills that Pay won still close; the others stay refused.
update f set t = pg_temp.now_do(pg_temp.take(id)) where pg_temp.stands(id) like 'accepted|%';
select is((select array_agg(pg_temp.stands(id)) from f
            where pg_temp.stands(id) not in ('paid|1|-12345|paid|9655|9655|0|9655', 'sent|0|0|none|22000|22000|0|22000')),
  null, 'after the waiter receives: what is left of each balance is exactly its hold');
select is((select count(*)::integer from f
            cross join lateral public.wallet_balance(pg_temp.guest(f.n), '00000000-0000-4000-8000-000000025578', 'mxn', false) v
            where v.spendable_cents <> 0
               or v.available_cents < (select coalesce(sum(h.amount_cents), 0) from public.wallet_dispute_holds h
                                         where h.consumer_id = pg_temp.guest(f.n) and h.status = 'held')),
  0, 'no guest can spend a cent, and no held cent was spent: every hold is still covered by the balance');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025578')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5578')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5578')
  + (select count(*)::integer from public.wallet_dispute_holds where stripe_dispute_id like 'dp_5578c_%'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
