-- MESITA-5547 — two writers at once on one ticket row are judged one after
-- the other: the trigger that refuses a move out of a final status reads the
-- row as the first writer left it, never the row the second writer saw before
-- it waited. Two real sessions (dblink) meet on one row:
--   · a gift a friend is taking (wallet_claim_gift) and a direct write that
--     takes it back and clears the claim: the direct write waits, then is
--     refused. Without the trigger it would pass every CHECK and the gift's
--     credit would stand twice, with the friend and with the sender's row;
--   · a purchase being refunded whole (wallet_refund_purchase) and a direct
--     write of a part refund: the direct write waits, then is refused;
--   · a bill being cancelled and a direct write that sends it: the send waits,
--     then is refused, so a visit is never In progress again after it ended;
--   · the one door out: a purchase being marked failed and Stripe's late
--     completion (wallet_credit_purchase): the completion waits, then credits
--     the guest, and the row is stored paid.
-- Each is run with the first write held open inside its transaction, so the
-- second is seen WAITING; then a claim and a direct take-back are sent at the
-- same moment, six gifts: one of the two wins, never both.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 5547. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- Every move, one writer at a time, is in ticket_final_status.test.sql.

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
    raise exception 'ticket_final_status_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025547';
begin
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_gifts where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.pay_bills where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5547';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5547';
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
      perform dblink_connect('probe5547', c);
      perform dblink_disconnect('probe5547');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(14);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025547', 'mesita-5547-final-race', 'active', 'generating', 'MXN', 'Final Race Probe');
update public.place_google set google_name = 'Final Race Probe' where place_id = '00000000-0000-4000-8000-000000025547';

-- Guest n; the one ticket of each kind it gets carries the same id.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5547')::uuid; $$;
-- The friend who takes guest n's gift.
create function pg_temp.friend(p_n integer) returns uuid language sql as $$
  select pg_temp.guest(500 + p_n); $$;
create function pg_temp.person(p_id uuid) returns void language plpgsql as $$
begin
  insert into auth.users (id) values (p_id);
  insert into public.consumers (id, first_name) values (p_id, 'Guest') on conflict do nothing;
end $$;

-- Guest n sent an open MX$50 gift; friend n exists.
create function pg_temp.gifted(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  perform pg_temp.person(g);
  perform pg_temp.person(pg_temp.friend(p_n));
  insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, status, request_id)
  values (g, g, '00000000-0000-4000-8000-000000025547', 5000, 'mxn', false, md5('5547a' || p_n) || md5('5547b' || p_n), 'open', g);
  return g;
end $$;
-- Guest n holds a purchase of MX$200 with a MX$20 bonus: paid and landed, or
-- still open.
create function pg_temp.bought(p_n integer, p_paid boolean) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  perform pg_temp.person(g);
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, stripe_checkout_session_id)
  values (g, g, '00000000-0000-4000-8000-000000025547', 20000, 'mxn', 'open', 'acct_test_5547c', 'voucher_200', 2000,
          'cs_test_5547c_' || p_n);
  if p_paid then
    perform public.wallet_credit_purchase(g, 'pi_test_5547c_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
  return g;
end $$;
-- Guest n has an open bill.
create function pg_temp.billed(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
begin
  perform pg_temp.person(g);
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, staff_key_hash, deadline_at, expires_at)
  values (g, g, '00000000-0000-4000-8000-000000025547', false, 'mxn', 'open', repeat('d', 64),
          now() + interval '10 minutes', now() + interval '10 minutes');
  return g;
end $$;

-- ── The writes, as text another session runs; each answers one jsonb ──
create function pg_temp.claim(p_n integer) returns text language sql as $$
  select format('select public.wallet_claim_gift(%L, %L, false)', md5('5547a' || p_n) || md5('5547b' || p_n), pg_temp.friend(p_n)); $$;
-- A direct write that takes the gift back and clears any claim on it.
create function pg_temp.take_back_direct(p_n integer) returns text language sql as $$
  select format('with u as (update public.wallet_gifts set status = ''taken_back'', taken_back_at = now(), claimed_at = null, recipient_id = null where id = %L returning 1) select jsonb_build_object(''outcome'', ''written'', ''rows'', count(*)) from u',
                pg_temp.guest(p_n)); $$;
create function pg_temp.refund_whole(p_n integer) returns text language sql as $$
  select format('select public.wallet_refund_purchase(%L, 20000)', pg_temp.guest(p_n)); $$;
-- A direct write of a part refund, by a writer that read the row while it was paid.
create function pg_temp.part_refund_direct(p_n integer) returns text language sql as $$
  select format('with u as (update public.wallet_purchases set status = ''partly_refunded'', refunded_cents = 5000, updated_at = now() where id = %L returning 1) select jsonb_build_object(''outcome'', ''written'', ''rows'', count(*)) from u',
                pg_temp.guest(p_n)); $$;
create function pg_temp.cancel_direct(p_n integer) returns text language sql as $$
  select format('with u as (update public.pay_bills set status = ''cancelled'', ended_by = ''waiter'', updated_at = now() where id = %L returning 1) select jsonb_build_object(''outcome'', ''written'', ''rows'', count(*)) from u',
                pg_temp.guest(p_n)); $$;
create function pg_temp.send_direct(p_n integer) returns text language sql as $$
  select format('with u as (update public.pay_bills set status = ''sent'', version = version + 1, bill_cents = 15000, quote = ''{}''::jsonb, updated_at = now() where id = %L returning 1) select jsonb_build_object(''outcome'', ''written'', ''rows'', count(*)) from u',
                pg_temp.guest(p_n)); $$;
-- What _shared/wallet/purchases.ts releasePurchase writes.
create function pg_temp.fail_direct(p_n integer) returns text language sql as $$
  select format('with u as (update public.wallet_purchases set status = ''failed'', stripe_error = ''card_declined'', updated_at = now() where id = %L and status in (''opening'', ''open'') returning 1) select jsonb_build_object(''outcome'', ''written'', ''rows'', count(*)) from u',
                pg_temp.guest(p_n)); $$;
create function pg_temp.complete_late(p_n integer) returns text language sql as $$
  select format('select public.wallet_credit_purchase(%L, %L, now() - interval ''1 minute'', now() - interval ''1 minute'')',
                pg_temp.guest(p_n), 'pi_test_5547late_' || p_n); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5547', 'b5547'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5547', 'b5547'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
  end loop;
end $$;
-- The answer of a query sent to a connection; a refusal is its message.
create function pg_temp.answer(p_conn text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  select t.r into r from dblink_get_result(p_conn) as t(r jsonb);
  return r;
exception when others then
  return jsonb_build_object('refused', sqlerrm);
end $$;

-- The first write runs and stays open in its transaction; the second is sent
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
  perform dblink_exec('a5547', 'begin');
  select r into a from dblink('a5547', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5547', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5547', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5547');
  perform dblink_exec('a5547', 'commit');
  b := pg_temp.answer('b5547');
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
    perform dblink_send_query('b5547', p_other);
    perform dblink_send_query('a5547', p_one);
  else
    perform dblink_send_query('a5547', p_one);
    perform dblink_send_query('b5547', p_other);
  end if;
  a := pg_temp.answer('a5547');
  b := pg_temp.answer('b5547');
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- What one write said: its outcome, its code, or the refusal.
create function pg_temp.word(p jsonb) returns text language sql as $$
  select coalesce(p->>'refused', p->>'outcome', p->>'code'); $$;
-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', pg_temp.word(p->'first'), '>', pg_temp.word(p->'second'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, r jsonb);

-- ── A gift being taken: a direct take-back waits, and is refused ──
do $$ begin perform pg_temp.gifted(1); end $$;
insert into s values (1, pg_temp.race(pg_temp.claim(1), pg_temp.take_back_direct(1)));
select is((select pg_temp.said(r) from s where n = 1),
  'claimed > ticket_final_status: a gift ticket stored as claimed is final and cannot become taken_back waited',
  'a claim in flight: the direct take-back waits for it, then is refused');
select is(
  (select concat_ws('|', status, recipient_id = pg_temp.friend(1), taken_back_at is null) from public.wallet_gifts where id = pg_temp.guest(1)),
  'claimed|t|t', 'the gift is the friend''s, and was not taken back');
select is(
  (select coalesce(sum(amount_cents), 0)::integer from public.wallet_entries
    where gift_id = pg_temp.guest(1) and consumer_id = pg_temp.friend(1)),
  5000, 'the friend holds its MX$50 once');

-- ── A whole refund in flight: a direct part refund waits, and is refused ──
do $$ begin perform pg_temp.bought(2, true); end $$;
insert into s values (2, pg_temp.race(pg_temp.refund_whole(2), pg_temp.part_refund_direct(2)));
select is((select pg_temp.said(r) from s where n = 2),
  'applied > ticket_final_status: a voucher ticket stored as refunded is final and cannot become partly_refunded waited',
  'a whole refund in flight: the direct part refund waits for it, then is refused');
select is(
  (select concat_ws('|', status, refunded_cents) from public.wallet_purchases where id = pg_temp.guest(2)),
  'refunded|20000', 'the purchase stands refunded whole');

-- ── A bill being cancelled: a direct send waits, and is refused ──
do $$ begin perform pg_temp.billed(3); end $$;
insert into s values (3, pg_temp.race(pg_temp.cancel_direct(3), pg_temp.send_direct(3)));
select is((select pg_temp.said(r) from s where n = 3),
  'written > ticket_final_status: a visit ticket stored as cancelled is final and cannot become sent waited',
  'a cancel in flight: the direct send waits for it, then is refused');
select is(
  (select concat_ws('|', status, ended_by, version) from public.pay_bills where id = pg_temp.guest(3)),
  'cancelled|waiter|0', 'the bill stands cancelled and was never sent');

-- ── The door: marked failed, then Stripe completes the payment ──
do $$ begin perform pg_temp.bought(4, false); end $$;
insert into s values (4, pg_temp.race(pg_temp.fail_direct(4), pg_temp.complete_late(4)));
select is((select pg_temp.said(r) from s where n = 4), 'written > credited waited',
  'a purchase being marked failed: Stripe''s completion waits for the mark, then credits the guest');
select is(
  (select status from public.wallet_purchases where id = pg_temp.guest(4)), 'paid',
  'the purchase is stored paid');
select is(
  (select available_cents from public.wallet_balance(pg_temp.guest(4), '00000000-0000-4000-8000-000000025547', 'mxn', false)),
  22000, 'and the guest holds the MX$200 and its MX$20 bonus');

-- ── A claim and a direct take-back at the same moment, six gifts ──
create temp table f (n integer primary key, r jsonb);
do $$ begin perform pg_temp.gifted(g) from generate_series(11, 16) g; end $$;
insert into f select g, pg_temp.at_once(pg_temp.claim(g), pg_temp.take_back_direct(g), g % 2 = 0) from generate_series(11, 16) g;
select is((select string_agg(distinct r->>'error', ' · ') from f), null,
  'a claim and a direct take-back at the same moment, six gifts: no race breaks');
-- One of the two wins. The claim first: the take-back is refused. The
-- take-back first: the claim answers taken_back and credits nobody.
select is(
  (select array_agg(n || ': ' || pg_temp.word(r->'one') || ' / ' || pg_temp.word(r->'other') order by n) from f
    where not (
      (pg_temp.word(r->'one') = 'claimed'
        and pg_temp.word(r->'other') = 'ticket_final_status: a gift ticket stored as claimed is final and cannot become taken_back')
      or (pg_temp.word(r->'one') = 'taken_back' and pg_temp.word(r->'other') = 'written'))),
  null, 'each gift: one of the two wins and the other is turned away');
select is(
  (select array_agg(g.id order by g.id) from public.wallet_gifts g
    where g.place_id = '00000000-0000-4000-8000-000000025547'
      and (select coalesce(sum(e.amount_cents), 0) from public.wallet_entries e where e.gift_id = g.id)
          <> case when g.status = 'claimed' then 5000 else 0 end),
  null, 'a friend holds a gift''s credit exactly when the gift is stored claimed');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025547')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5547')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5547')
  + (select count(*)::integer from public.wallet_purchases where stripe_account_id = 'acct_test_5547c')
  + (select count(*)::integer from public.wallet_gifts where token_hash in (select md5('5547a' || g) || md5('5547b' || g) from generate_series(1, 16) g))
  + (select count(*)::integer from public.pay_bills where id::text like '00000000-0000-4000-8000-00009___5547'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
