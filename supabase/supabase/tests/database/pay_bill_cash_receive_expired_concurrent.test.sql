-- MESITA-6202 — the owner's cash received racing the ticket's timer never
-- fails. An accepted cash bill whose clock has run out is ended by the timer
-- (pay_bill_end) while the owner taps "cash received" (pay_bill_cash_receive):
-- both take the guest's pay_bill_lock and wallet_lock, so one waits for the
-- other. Receive first: refused 'ended' (nothing was going through), then the
-- timer ends the bill. Timer first: the bill is expired and the receive is
-- refused 'expired'. Either way no call raises, the hold is released and the
-- bill is never paid. Two real sessions (dblink), eight bills, sent at the
-- same moment with either one a hair ahead.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 6205. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.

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
    raise exception 'pay_bill_cash_receive_expired_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000016205';
begin
  delete from public.wallet_payments where place_id = p;
  delete from public.pay_bills where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___6205';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___6205';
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
      perform dblink_connect('probe6205', c);
      perform dblink_disconnect('probe6205');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(4);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016205', 'mesita-6205-cash-race', 'active', 'generating', 'MXN', 'Cash Race Probe');

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '6205')::uuid; $$;
-- Guest n's accepted cash bill of MX$100.00 and the open hold it took.
create function pg_temp.accepted(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  p uuid := '00000000-0000-4000-8000-000000016205';
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, bill_cents, tip_cents, quote,
                                tender, credit_cents, cash_cents, card_cents, held_at, staff_key_hash, expires_at)
  values (g, g, p, false, 'mxn', 'accepted', 10000, 0, '{}'::jsonb,
          'cash', 0, 10000, 0, now(), repeat('a', 64), now() + interval '1 hour');
  insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
                                      currency, status, request_id, livemode, expires_at, part, bill_id)
  values (g, p, 10000, 0, 0, 10000, 0, 'mxn', 'open', g, false, now() + interval '1 hour', 'outside', g);
  return g;
end $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a6205', 'b6205'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a6205', 'b6205'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
  end loop;
end $$;
-- Both sent at the same moment, the first or the second a hair ahead.
create function pg_temp.at_once(p_one text, p_other text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b6205', p_other);
    perform dblink_send_query('a6205', p_one);
  else
    perform dblink_send_query('a6205', p_one);
    perform dblink_send_query('b6205', p_other);
  end if;
  select r into a from dblink_get_result('a6205') as t(r jsonb);
  select r into b from dblink_get_result('b6205') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- The owner's cash received and the settle's timer end, both judged an hour
-- from now, when the ticket's clock has run out.
create function pg_temp.receive(p_n integer) returns text language sql as $$
  select format('select public.pay_bill_cash_receive(%L, %L, 10000, now() + interval ''1 hour'')',
                pg_temp.guest(p_n), '00000000-0000-4000-8000-000000016205'); $$;
create function pg_temp.timer(p_n integer) returns text language sql as $$
  select format('select public.pay_bill_end(%L, ''timer'', null, null, now() + interval ''1 hour'')', pg_temp.guest(p_n)); $$;

-- ── Eight bills, the receive and the timer sent at the same moment ──
create temp table f (n integer primary key, r jsonb);
insert into f (n) select g from generate_series(1, 8) g;
select pg_temp.accepted(n) from f;

update f set r = pg_temp.at_once(pg_temp.receive(n), pg_temp.timer(n), n % 2 = 0);

select is((select string_agg(distinct r->>'error', ' · ') from f), null,
  'cash received and the timer at the same moment, eight bills: no call fails');
select is((select array_agg(n) from f
            where r->'one'->>'code' not in ('ended', 'expired') or r->'other'->>'outcome' is distinct from 'ended'),
  null, 'whichever came first, the receive is refused ended or expired and the timer ends the bill');
select is((select count(*)::integer from f
            where (select b.status from public.pay_bills b where b.id = pg_temp.guest(f.n)) <> 'expired'
               or exists (select 1 from public.wallet_payments w where w.bill_id = pg_temp.guest(f.n) and (w.paid_at is not null or w.status <> 'failed'))),
  0, 'every bill ends expired and its hold is released: none is paid');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where slug like 'mesita-6205-%')
  + (select count(*)::integer from public.pay_bills where place_id = '00000000-0000-4000-8000-000000016205')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___6205')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___6205'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
