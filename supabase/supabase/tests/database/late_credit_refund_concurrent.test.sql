-- MESITA-6205 (money) — a late payment on a given-up purchase and a refund of
-- it race. Two real sessions (dblink) send as the service role, at once, six
-- times each:
--   · two late payments of one given-up purchase: exactly one credits it;
--   · a late payment and a full refund of one given-up purchase: whichever
--     takes the row lock first, the purchase ends refunded with nothing
--     uncovered and a net-zero ledger, and the guest's other credit stays.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 6205. dblink is installed for the run and dropped after if it was
-- not there.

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
    raise exception 'late_credit_refund_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000026205';
begin
  delete from public.consumer_notifications where consumer_id::text like '00000000-0000-4000-8000-00009___6205';
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_purchases where place_id = p and basket_lead_id is not null;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___6205';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___6205';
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

select plan(6);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000026205', 'mesita-6205-late-credit-race', 'active', 'generating', 'MXN', 'Late Credit Race Probe');
update public.place_google set google_name = 'Late Credit Race Probe' where place_id = '00000000-0000-4000-8000-000000026205';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '6205')::uuid; $$;
-- A guest with MX$500 of other credit, spendable now, and one given-up
-- (needs_review, never paid) MX$1,000 + MX$150 purchase carrying the guest's id.
create function pg_temp.given_up(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  o uuid := ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '6205')::uuid;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, stripe_payment_intent_id)
  values (o, g, '00000000-0000-4000-8000-000000026205', 50000, 'mxn', 'open', 'acct_test_6205c', 'voucher_500', 0,
          'pi_test_6205c_o' || p_n);
  perform public.wallet_credit_purchase(o, 'pi_test_6205c_o' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, stripe_payment_intent_id)
  values (g, g, '00000000-0000-4000-8000-000000026205', 100000, 'mxn', 'needs_review', 'acct_test_6205c', 'voucher_1000', 15000,
          'pi_test_6205c_' || p_n);
  return g;
end $$;

create function pg_temp.credit(p_n integer) returns text language sql as $$
  select format('select public.wallet_credit_purchase(%L, %L, now(), now() + interval ''3 hours'') ->> ''outcome''',
                pg_temp.guest(p_n), 'pi_test_6205c_' || p_n); $$;
create function pg_temp.refund(p_n integer) returns text language sql as $$
  select format('select public.wallet_refund_purchase(%L, 100000) ->> ''outcome''', pg_temp.guest(p_n)); $$;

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
    perform dblink_exec(c, 'set role service_role');
  end loop;
end $$;
create function pg_temp.at_once(p_a text, p_b text) returns jsonb language plpgsql as $$
declare
  a text;
  b text;
begin
  perform pg_temp.dial();
  perform dblink_send_query('a6205', p_a);
  perform dblink_send_query('b6205', p_b);
  select r into a from dblink_get_result('a6205') as t(r text);
  select r into b from dblink_get_result('b6205') as t(r text);
  perform pg_temp.hang_up();
  return jsonb_build_object('a', a, 'b', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- ── Two late payments at once, six times ──
create temp table f (n integer primary key, r jsonb);
select pg_temp.given_up(g) from generate_series(1, 6) g;
insert into f select g, pg_temp.at_once(pg_temp.credit(g), pg_temp.credit(g)) from generate_series(1, 6) g;
select is((select string_agg(distinct r ->> 'error', ' · ') from f), null,
  'two late payments of one given-up purchase at the same moment, six purchases: neither fails');
select is(
  (select array_agg(n || ': ' || r::text order by n) from f
    where array[r ->> 'a', r ->> 'b'] is distinct from array['credited', 'already_paid']
      and array[r ->> 'a', r ->> 'b'] is distinct from array['already_paid', 'credited']),
  null, 'each purchase is credited by exactly one of the two');
select is(
  (select array_agg(n order by n) from f
    where (select sum(amount_cents) from public.wallet_entries where purchase_id = pg_temp.guest(n)) <> 115000),
  null, 'and its price and bonus landed once');

-- ── A late payment and a refund at once, six times ──
create temp table h (n integer primary key, r jsonb);
select pg_temp.given_up(g) from generate_series(11, 16) g;
insert into h select g, pg_temp.at_once(pg_temp.credit(g), pg_temp.refund(g)) from generate_series(11, 16) g;
select is((select string_agg(distinct r ->> 'error', ' · ') from h), null,
  'a late payment and a refund of one given-up purchase at the same moment, six purchases: neither fails');
select is(
  (select array_agg(n order by n) from h
    where (select status || '|' || uncovered_cents from public.wallet_purchases where id = pg_temp.guest(n)) <> 'refunded|0'
       or (select coalesce(sum(amount_cents), 0) from public.wallet_entries where purchase_id = pg_temp.guest(n)) <> 0),
  null, 'each ends refunded, nothing uncovered, and a net-zero ledger');
select is(
  (select array_agg(n order by n) from h
    where (select sum(amount_cents) from public.wallet_entries
            where consumer_id = pg_temp.guest(n) and purchase_id <> pg_temp.guest(n)) <> 50000),
  null, 'and the guest''s other MX$500 is untouched');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
