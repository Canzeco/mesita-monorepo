-- MESITA-5553 (Genesis E7, O1 point 23) — the concurrent orders of paying a
-- bill with credits. Two real sessions (dblink) meet on one bill:
--   · the guest's Pay and the waiter's Receive, at once: the bill closes once
--     and the credit is spent once;
--   · Pay and an end (✕), at once: the credit is spent or freed, never both;
--   · Receive and an end, at once: the same.
-- Each pair is run both ways with the first call held open inside its
-- transaction, so the second is seen WAITING for it (pay_bill_lock ·
-- wallet_lock), and then again with both sent at the same moment.
--
-- MESITA-5590: two guests' bills spent at once at one place. Each spend
-- names the credit line it repaid under the place's lock, so the second
-- waits for the first and no line is repaid twice.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5553. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The effects, to the cent, are in pay_bill_credits.test.sql.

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
    raise exception 'pay_bill_credits_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025553';
begin
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_payments where place_id = p;
  delete from public.pay_bills where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.place_credit_lines where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5553';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5553';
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
      perform dblink_connect('probe5553', c);
      perform dblink_disconnect('probe5553');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(35);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025553', 'mesita-5553-concurrent', 'active', 'generating', 'MXN', 'Concurrent Probe');
update public.place_google set google_name = 'Concurrent Probe' where place_id = '00000000-0000-4000-8000-000000025553';
-- Two approved credit lines (MESITA-5590): the older MX$200, smaller than one
-- guest's credit, and a newer one that holds the rest.
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
select '00000000-0000-4000-8000-000000025553', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
       'ecb', l.local_cents, 200, 1000, 500,
       'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
       'approved', l.signed_at, l.signed_at
  from (values (20000, now() - interval '2 days'), (10000000, now() - interval '1 day')) l(local_cents, signed_at);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5553')::uuid; $$;
-- A new guest with MX$220 of credit and a sent credits-only bill of MX$123.45.
create function pg_temp.sent(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  p uuid := '00000000-0000-4000-8000-000000025553';
  h text := repeat(md5('qr5553c-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, p, 20000, 'mxn', 'open', 'acct_test_5553c', 'voucher_200', 2000, 1000, 'cs_test_5553c_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_5553c_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  perform public.pay_code_set(g, h);
  o := public.pay_bill_open(h, null, p, 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, p, 0, 12345,
    -- MESITA-7096: credit that covers it all is paid by the guest's tap alone;
    -- a tip waits for the waiter. Bills 3 and 14 to 19 race the single tap.
    case when p_n = 3 or p_n between 14 and 19 then 0 else 500 end, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.pay(p_n integer, p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_accept(%L, %L, 1, %L)', p_bill, pg_temp.guest(p_n), repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_receive(%L, %L, 1, %L)', p_bill, '00000000-0000-4000-8000-000000025553', repeat('e', 64)); $$;
create function pg_temp.guest_ends(p_n integer, p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_end(%L, ''guest'', null, %L)', p_bill, pg_temp.guest(p_n)); $$;
create function pg_temp.waiter_ends(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_end(%L, ''waiter'', %L, null)', p_bill, '00000000-0000-4000-8000-000000025553'); $$;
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
  foreach c in array array['a5553', 'b5553'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5553', 'b5553'] loop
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
  perform dblink_exec('a5553', 'begin');
  select r into a from dblink('a5553', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5553', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5553', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5553');
  perform dblink_exec('a5553', 'commit');
  select r into b from dblink_get_result('b5553') as t(r jsonb);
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
    perform dblink_send_query('b5553', p_other);
    perform dblink_send_query('a5553', p_one);
  else
    perform dblink_send_query('a5553', p_one);
    perform dblink_send_query('b5553', p_other);
  end if;
  select r into a from dblink_get_result('a5553') as t(r jsonb);
  select r into b from dblink_get_result('b5553') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a bill stands: status|its spends|their sum|its payment rows|the guest's available|held|spendable.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select concat_ws('|', b.status,
    (select count(*) from public.wallet_entries e join public.wallet_payments w on w.id = e.payment_id
      where w.bill_id = b.id and e.kind = 'spend'),
    (select coalesce(sum(e.amount_cents), 0) from public.wallet_entries e join public.wallet_payments w on w.id = e.payment_id
      where w.bill_id = b.id and e.kind = 'spend'),
    (select coalesce(string_agg(w.status, ',' order by w.created_at), 'none') from public.wallet_payments w where w.bill_id = b.id),
    v.available_cents, v.held_cents, v.spendable_cents)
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
insert into s (n, id) select g, pg_temp.sent(g) from generate_series(1, 7) g;

-- ── Pay and Receive at once: the bill closes once ──
update s set r = pg_temp.race(pg_temp.pay(1, id), pg_temp.take(id)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'accepted > paid waited', 'Pay in flight: Receive waits for it, then closes the bill');
select is((select pg_temp.stands(id) from s where n = 1), 'paid|1|-12345|paid|9655|0|9655', 'closed once: one payment, one spend of the credit part');

update s set r = pg_temp.race(pg_temp.take(id), pg_temp.pay(2, id)) where n = 2;
select is((select pg_temp.said(r) || ' ' || (r->'second'->>'status') from s where n = 2), 'not_accepted > accepted waited due',
  'Receive in flight before the guest paid: refused, and Pay waits for it, then holds');
select pg_temp.now_do(pg_temp.take(id)) from s where n = 2;
select is((select pg_temp.stands(id) from s where n = 2), 'paid|1|-12345|paid|9655|0|9655', 'closed once: one payment, one spend of the credit part');

-- ── Pay and an end at once: spent or freed, never both ──
-- Credit covers this one, so this Pay is the tap that spends.
update s set r = pg_temp.race(pg_temp.pay(3, id), pg_temp.waiter_ends(id)) where n = 3;
select is((select pg_temp.said(r) from s where n = 3), 'accepted > paid waited', 'Pay in flight spends: the end waits and is refused, paid');
select is((select pg_temp.stands(id) from s where n = 3), 'paid|1|-12345|paid|9655|0|9655', 'spent once, nothing freed');

update s set r = pg_temp.race(pg_temp.waiter_ends(id), pg_temp.pay(4, id)) where n = 4;
select is((select pg_temp.said(r) from s where n = 4), 'ended > ended waited', 'the end in flight: Pay waits and is refused, ended');
select is((select pg_temp.stands(id) from s where n = 4), 'cancelled|0|0|none|22000|0|22000', 'nothing held, nothing spent');

update s set r = pg_temp.race(pg_temp.pay(5, id), pg_temp.guest_ends(5, id)) where n = 5;
select is((select pg_temp.said(r) from s where n = 5), 'accepted > ended waited', 'Pay in flight only holds: the end waits, then frees the hold');
select is((select pg_temp.stands(id) from s where n = 5), 'cancelled|0|0|failed|22000|0|22000', 'freed, never spent: the balance is whole');

-- ── Receive and an end at once, on a bill the guest already paid ──
select is((select pg_temp.now_do(pg_temp.pay(6, id))->>'status' from s where n = 6), 'due', 'the guest paid first: the credit is held');
update s set r = pg_temp.race(pg_temp.take(id), pg_temp.guest_ends(6, id)) where n = 6;
select is((select pg_temp.said(r) from s where n = 6), 'paid > paid waited', 'Receive in flight spends: the guest''s ✕ waits and is refused, paid');
select is((select pg_temp.stands(id) from s where n = 6), 'paid|1|-12345|paid|9655|0|9655', 'spent once, nothing freed');

select is((select pg_temp.now_do(pg_temp.pay(7, id))->>'status' from s where n = 7), 'due', 'the guest paid first: the credit is held');
update s set r = pg_temp.race(pg_temp.guest_ends(7, id), pg_temp.take(id)) where n = 7;
select is((select pg_temp.said(r) from s where n = 7), 'ended > ended waited', 'the guest''s ✕ in flight frees: Receive waits and is refused, ended');
select is((select pg_temp.stands(id) from s where n = 7), 'cancelled|0|0|failed|22000|0|22000', 'freed, never spent: the balance is whole');

-- ── The same pairs with nothing held open: both sent at the same moment ──
create temp table f (n integer primary key, id uuid, pair text, r jsonb);
insert into f (n, id, pair)
select g, pg_temp.sent(g), case when g <= 13 then 'receive' else 'end' end from generate_series(8, 19) g;

update f set r = pg_temp.at_once(pg_temp.pay(n, id), pg_temp.take(id), n % 2 = 0) where pair = 'receive';
-- A Receive that got there first was refused: the waiter taps it now.
update f set r = r || jsonb_build_object('again', pg_temp.now_do(pg_temp.take(id))) where pair = 'receive';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'receive'), null, 'Pay and Receive at the same moment, six bills: no call fails');
select is((select array_agg(distinct pg_temp.stands(id)) from f where pair = 'receive'), array['paid|1|-12345|paid|9655|0|9655'],
  'every one closes once, with one spend of the credit part');

update f set r = pg_temp.at_once(pg_temp.pay(n, id), pg_temp.waiter_ends(id), n % 2 = 0) where pair = 'end';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'end'), null, 'Pay and the waiter''s ✕ at the same moment: no call fails');
select is((select array_agg(pg_temp.stands(id)) from f
            where pair = 'end'
              and pg_temp.stands(id) not in ('paid|1|-12345|paid|9655|0|9655', 'cancelled|0|0|none|22000|0|22000')),
  null, 'every one is paid with one spend, or ended with the balance whole: never both');

-- ── The place, after all nineteen bills ──
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000025553', 'mxn', false),
  19 * 22000 - 12345 * (select count(*)::integer from public.pay_bills
                         where place_id = '00000000-0000-4000-8000-000000025553' and status = 'paid'),
  'the outstanding is what nineteen guests bought less one credit part per paid bill, to the cent');
select is((select count(*)::integer from public.wallet_entries where place_id = '00000000-0000-4000-8000-000000025553' and kind = 'spend'),
  (select count(*)::integer from public.pay_bills where place_id = '00000000-0000-4000-8000-000000025553' and status = 'paid'),
  'one spend per paid bill');
select is((select count(*)::integer from public.wallet_payments
            where place_id = '00000000-0000-4000-8000-000000025553' and status in ('opening', 'open')), 0, 'no hold is left behind');

-- ── Two guests' bills spent at once: each spend names its line once (MESITA-5590) ──
create temp table t (n integer primary key, id uuid, r jsonb);
insert into t (n, id) select g, pg_temp.sent(g) from generate_series(20, 21) g;
select is((select string_agg(pg_temp.now_do(pg_temp.pay(n, id))->>'status', ' ' order by n) from t), 'due due',
  'two guests paid first: both credits are held');
update t set r = pg_temp.race(pg_temp.take(id), pg_temp.take((select id from t where n = 21))) where n = 20;
select is((select pg_temp.said(r) from t where n = 20), 'paid > paid waited',
  'one guest''s spend in flight: another guest''s spend at the place waits for it, then lands');
select is((select array_agg(distinct pg_temp.stands(id)) from t), array['paid|1|-12345|paid|9655|0|9655'],
  'both bills close, each with one spend of its credit part');
select is(
  (select count(*)::integer from public.wallet_entries e
    where e.place_id = '00000000-0000-4000-8000-000000025553'
      and e.amount_cents <> coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.entry_id = e.id), 0)),
  0, 'every entry at the place, the raced spends included, has links that sum to its amount');
select is(
  (select count(*)::integer from public.place_credit_lines l
    cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                          from public.wallet_entry_lines k where k.line_id = l.id) b
   where l.place_id = '00000000-0000-4000-8000-000000025553' and (b.owed_cents < 0 or b.owed_cents > l.local_cents)),
  0, 'no line is repaid below zero or drawn past its amount');
select is(
  (select sum(used_cents)::integer from public.place_credit_line_chain('00000000-0000-4000-8000-000000025553', false)),
  public.wallet_place_outstanding('00000000-0000-4000-8000-000000025553', 'mxn', false),
  'Σ used over the lines = the place''s outstanding');

-- ── Two sweeps meet on one ticket past its clock: it ends once (MESITA-5720) ──
-- The bill sweep runs every minute on its own job; a slow tick and the next
-- one, or the old settle tick during the deploy, can end the same ticket.
create function pg_temp.timer_ends(p_bill uuid) returns text language sql as $$
  select format('select public.pay_bill_end(%L, ''timer'', %L, null, now() + interval ''10 minutes'')', p_bill, '00000000-0000-4000-8000-000000025553'); $$;
create temp table w (n integer primary key, id uuid, r jsonb);
insert into w (n, id) select g, pg_temp.sent(g) from generate_series(22, 23) g;
update w set r = pg_temp.race(pg_temp.timer_ends(id), pg_temp.timer_ends(id)) where n = 22;
select is((select pg_temp.said(r) from w where n = 22), 'ended > already waited',
  'one sweep''s end in flight: the other waits for it, then reads it as already ended');
select is((select pg_temp.stands(id) from w where n = 22), 'cancelled|0|0|none|22000|0|22000', 'ended once: nothing held, nothing spent');

select is((select pg_temp.now_do(pg_temp.pay(n, id))->>'status' from w where n = 23), 'opening', 'a guest paid and both phones went: the credit is held');
update w set r = pg_temp.at_once(pg_temp.timer_ends(id), pg_temp.timer_ends(id), false) where n = 23;
select is((select array(select x from unnest(array[coalesce(r->'one'->>'outcome', r->'one'->>'code', r->>'error'),
                                                    coalesce(r->'other'->>'outcome', r->'other'->>'code', r->>'error')]) x order by x)
             from w where n = 23),
  array['already', 'ended'], 'two sweeps at the same moment: one ends it, the other reads already');
select is((select pg_temp.stands(id) from w where n = 23), 'expired|0|0|failed|22000|0|22000', 'the hold is freed once: the balance is whole');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025553')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5553')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5553'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
