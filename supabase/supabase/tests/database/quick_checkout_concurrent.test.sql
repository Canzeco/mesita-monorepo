-- MESITA-8110 (money) — two people act on one Quick Checkout voucher at the
-- same moment. Two real sessions (dblink) send as the service role, at once,
-- six times each:
--   · two people take it: one has it, the other is told it is taken;
--   · one takes it while its card payment is refunded in full: never both the
--     money back and credit, in either order;
--   · one takes it while the paying browser changes the address: either the
--     old link won, or it is dead;
--   · two settles of one payment credit it once.
--
-- Other sessions only see committed rows, so this file commits its fixtures and
-- deletes them at the end, and deletes any left by a run that died before
-- starting. Every id ends in 8110. dblink is installed for the run and dropped
-- after if it was not there.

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
    raise exception 'quick_checkout_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-0000000c8110';
begin
  delete from public.consumer_notifications where consumer_id::text like '00000000-0000-4000-8000-000097__8110';
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-000097__8110';
  delete from auth.users where id::text like '00000000-0000-4000-8000-000097__8110';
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
      perform dblink_connect('probe8110', c);
      perform dblink_disconnect('probe8110');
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
  ('00000000-0000-4000-8000-0000000c8110', 'mesita-8110-race', 'active', 'generating', 'MXN', 'Quick Race Probe');
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000970' || p_n || '8110')::uuid; $$;
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 2) g;
insert into public.consumers (id, first_name) select pg_temp.guest(g), 'Guest' from generate_series(1, 2) g on conflict do nothing;

create function pg_temp.buy(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000098' || lpad(p_n::text, 2, '0') || '8110')::uuid; $$;
create function pg_temp.hash(p text) returns text language sql as $$ select encode(sha256(p::bytea), 'hex'); $$;
-- An unpaid MX$200 Quick purchase with its MX$10 bonus.
create function pg_temp.opened(p_n integer) returns void language sql as $$
  insert into public.wallet_purchases (id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents,
                                       paid_by, request_id, channel, stripe_checkout_session_id)
  values (pg_temp.buy(p_n), '00000000-0000-4000-8000-0000000c8110', 20000, 'mxn', 'open', 'acct_test_8110', 'voucher_200', 1000,
          'quick_checkout', pg_temp.buy(p_n), 'web', 'cs_race_8110_' || p_n);
  insert into public.voucher_links (purchase_id, key_hash, key_sealed, browser_hash)
  values (pg_temp.buy(p_n), pg_temp.hash('race key ' || p_n), 'sealed', pg_temp.hash('race browser')); $$;
create function pg_temp.settle(p_n integer) returns text language sql as $$
  select format('select public.wallet_quick_settle(%L, %L, %L, now(), now() + interval ''3 hours'', 0, ''refund'', null, null, ''p@example.com'') ->> ''outcome''',
                pg_temp.buy(p_n), 'cs_race_8110_' || p_n, 'pi_race_8110_' || p_n); $$;
create function pg_temp.sold(p_n integer) returns void language plpgsql as $$
begin
  perform pg_temp.opened(p_n);
  perform public.wallet_quick_settle(pg_temp.buy(p_n), 'cs_race_8110_' || p_n, 'pi_race_8110_' || p_n, now(), now() + interval '3 hours');
end $$;
create function pg_temp.claim(p_n integer, p_guest integer) returns text language sql as $$
  select format('select coalesce(r ->> ''code'', r ->> ''outcome'') from public.wallet_voucher_claim(%L, %L, false) r',
                pg_temp.hash('race key ' || p_n), pg_temp.guest(p_guest)); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a8110', 'b8110'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a8110', 'b8110'] loop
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
  perform dblink_send_query('a8110', p_a);
  perform dblink_send_query('b8110', p_b);
  select r into a from dblink_get_result('a8110') as t(r text);
  select r into b from dblink_get_result('b8110') as t(r text);
  perform pg_temp.hang_up();
  return jsonb_build_object('a', a, 'b', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

create temp table f (n integer primary key, r jsonb);

-- ── Two settles ──
select pg_temp.opened(g) from generate_series(1, 6) g;
insert into f select g, pg_temp.at_once(pg_temp.settle(g), pg_temp.settle(g)) from generate_series(1, 6) g;
select is(
  (select array_agg(n || ': ' || r::text order by n) from f where n between 1 and 6
    and not (r ->> 'a' is not null and r ->> 'b' is not null
             and array[r ->> 'a', r ->> 'b'] @> array['credited', 'already_paid'])),
  null, 'two settles of one payment: one credits it, neither fails');
select is(
  (select array_agg(n order by n) from f where n between 1 and 6
    and (select sum(amount_cents) from public.wallet_entries where purchase_id = pg_temp.buy(n)) is distinct from 21000),
  null, 'and its credit is there once');

-- ── Two people take it ──
select pg_temp.sold(g) from generate_series(11, 16) g;
insert into f select g, pg_temp.at_once(pg_temp.claim(g, 1), pg_temp.claim(g, 2)) from generate_series(11, 16) g;
select is(
  (select array_agg(n || ': ' || r::text order by n) from f where n between 11 and 16
    and array[r ->> 'a', r ->> 'b'] is distinct from array['claimed', 'claimed']),
  null, 'both get an answer');
-- outcome claimed and code claimed read the same, so the ledger says who won.
select is(
  (select array_agg(n order by n) from f where n between 11 and 16
    and ((select count(distinct e.consumer_id) from public.wallet_entries e where e.purchase_id = pg_temp.buy(n)) <> 1
         or exists (select 1 from public.wallet_entries e join public.wallet_purchases p on p.id = e.purchase_id
                     where p.id = pg_temp.buy(n) and e.consumer_id is distinct from p.consumer_id)
         or (select count(*) from public.consumer_notifications c where c.kind = 'credit_arrived' and c.payload ->> 'key' = pg_temp.buy(n)::text) <> 1)),
  null, 'one person has all of it, and only they are told');

-- ── Taken while it is refunded in full ──
select pg_temp.sold(g) from generate_series(21, 26) g;
insert into f select g, pg_temp.at_once(pg_temp.claim(g, 1),
  format('select public.wallet_refund_purchase(%L, 20000) ->> ''outcome''', pg_temp.buy(g))) from generate_series(21, 26) g;
select is(
  (select array_agg(n || ': ' || r::text order by n) from f where n between 21 and 26
    and (r ->> 'b' is distinct from 'applied' or coalesce(r ->> 'a', '') not in ('claimed', 'refunded'))),
  null, 'the refund always lands, and the person has it or is told');
select is(
  (select array_agg(n order by n) from f where n between 21 and 26
    and ((select sum(amount_cents) from public.wallet_entries where purchase_id = pg_temp.buy(n)) <> 0
         or (select status || '|' || uncovered_cents from public.wallet_purchases where id = pg_temp.buy(n)) <> 'refunded|0')),
  null, 'and nobody keeps the credit of money given back');

-- ── Taken while the address changes ──
select pg_temp.sold(g) from generate_series(31, 36) g;
insert into f select g, pg_temp.at_once(pg_temp.claim(g, 1),
  format('select coalesce(r ->> ''code'', ''changed'') from public.voucher_link_email_replace(%L, %L, ''new@example.com'', %L, ''sealed again'') r',
         pg_temp.buy(g), pg_temp.hash('race browser'), pg_temp.hash('race key ' || g || ' again'))) from generate_series(31, 36) g;
select is(
  (select array_agg(n || ': ' || r::text order by n) from f where n between 31 and 36
    and (r ->> 'a') || '|' || (r ->> 'b') is distinct from 'claimed|claimed' and (r ->> 'a') || '|' || (r ->> 'b') is distinct from 'gone|changed'),
  null, 'the old link won, or it is dead');
select is(
  (select array_agg(n order by n) from f where n between 31 and 36
    and (select p.claimed_at is not null from public.wallet_purchases p where p.id = pg_temp.buy(n)) <> (r ->> 'a' = 'claimed')),
  null, 'and a dead link gave nothing');
select is((select string_agg(distinct r ->> 'error', ' · ') from f), null, 'no pair ever failed or waited on each other for good');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
