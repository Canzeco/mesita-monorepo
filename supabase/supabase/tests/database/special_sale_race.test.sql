-- MESITA-7718 — two guests, the last Special voucher, one success.
-- wallet_open_purchase picks the advance, checks its room and takes the
-- credit under the place's money lock (wallet_purchase_cap), so two buys at
-- once never take the same face. This file runs the race for real: two more
-- database sessions (dblink), one buy left uncommitted while the other starts.
--
-- What a failure here would cost: one advance selling the same credit twice,
-- so Mesita sells more of a place's future sales than it paid for.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so the fixtures are committed and deleted at the
-- end (and at the start, for a run that died halfway). Every id ends in 7718.
-- It also turns money_config.collect_special_share on for the length of the
-- run and puts back what was there; a run that dies halfway leaves it on, in
-- the local database only.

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
    raise exception 'special_sale_race.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

create function pg_temp.place() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000f7718'::uuid; $$;
create function pg_temp.guest(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || p || '7718')::uuid; $$;

create function pg_temp.sweep() returns void language sql as $$
  select set_config('mesita.reset', 'on', true);  -- a signed credit line refuses deletes otherwise (MESITA-6197)
  delete from public.wallet_purchases where place_id = pg_temp.place();
  delete from public.special_advances where place_id = pg_temp.place();
  delete from public.place_credit_lines where place_id = pg_temp.place();
  delete from public.place_members where place_id = pg_temp.place();
  delete from public.place_payment_accounts where place_id = pg_temp.place();
  delete from public.places where id = pg_temp.place();
  delete from public.consumers where id in (pg_temp.guest('a'), pg_temp.guest('b'), pg_temp.guest('c'), pg_temp.guest('d'), pg_temp.guest('e'));
  delete from auth.users where id in (pg_temp.guest('a'), pg_temp.guest('b'), pg_temp.guest('c'), pg_temp.guest('d'), pg_temp.guest('e'));
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One guest's Special Small (price 200.00 + bonus 66.66 MXN, share 180.00) at
-- the place, as text.
create function pg_temp.buy(p_guest text, p_request text) returns text language sql as $$
  select format(
    $q$select public.wallet_open_purchase(
         jsonb_build_object('consumer_id', %L, 'place_id', %L,
           'amount_cents', 20000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7718_race',
           'voucher', 'special_small', 'bonus_cents', 6666, 'application_fee_cents', 18000,
           'request_id', %L, 'pay_source', 'card'),
         '[]'::jsonb, null)::text$q$,
    pg_temp.guest(p_guest), pg_temp.place(), ('00000000-0000-4000-8000-0000000' || p_request || '7718')::uuid);
$$;

-- True once the session p_pid is waiting for an advisory lock.
create function pg_temp.waits_for_lock(p_pid integer) returns boolean language plpgsql as $$
declare
  v_until timestamptz := clock_timestamp() + interval '15 seconds';
begin
  loop
    if exists (select 1 from pg_locks where pid = p_pid and locktype = 'advisory' and not granted) then
      return true;
    end if;
    if clock_timestamp() > v_until then return false; end if;
    perform pg_sleep(0.02);
  end loop;
end;
$$;

-- An advance as status:sold:left.
create function pg_temp.adv(p_ref text) returns text language sql as $$
  select status || ':' || sold_cents || ':' || (face_cents - sold_cents)
    from public.special_advances where place_id = pg_temp.place() and paid_reference = p_ref; $$;

select plan(13);

select pg_temp.sweep();

-- The switch, committed so the other sessions read it; put back at the end.
create temp table race_switch as
  select (money_config -> 'collect_special_share') as was from public.app_config where id = 1;
update public.app_config
   set money_config = coalesce(money_config, '{}'::jsonb) || '{"collect_special_share": true}'::jsonb
 where id = 1;

insert into auth.users (id) values (pg_temp.guest('a')), (pg_temp.guest('b')), (pg_temp.guest('c')), (pg_temp.guest('d')), (pg_temp.guest('e'));
insert into public.consumers (id) values (pg_temp.guest('a')), (pg_temp.guest('b')), (pg_temp.guest('c')), (pg_temp.guest('d')), (pg_temp.guest('e'));
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-7718-race', 'active', 'ready', 'MXN', 'Last Special Left');
-- An advance is paid to the place's own Stripe account, confirmed by its
-- owner (MESITA-7767): guest e owns the place.
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.place(), pg_temp.guest('e'), 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values (pg_temp.place(), 'acct_test_7718_race', false, true);
-- A live special line of MX$1,000, and two advances of exactly one Small
-- each (MX$266.66 of face), the first the older.
insert into public.place_credit_lines (place_id, livemode, kind, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values (pg_temp.place(), false, 'special', gen_random_uuid(), 'mxn', 'manual', 100000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());
insert into public.special_advances (place_id, livemode, paid_cents, face_cents, currency, paid_reference, status, created_at, payee_stripe_account_id)
values (pg_temp.place(), false, 13333, 26666, 'mxn', 'RACE-7718-1', 'selling', now() - interval '2 hours', 'acct_test_7718_race'),
       (pg_temp.place(), false, 13333, 26666, 'mxn', 'RACE-7718-2', 'selling', now() - interval '1 hour', 'acct_test_7718_race');

select is(
  (select special_small_left || ':' || special_big_left from public.place_special_left_batch(array[pg_temp.place()], false)),
  '2:0', 'the place has two Smalls left, one in each advance');

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ Guest A buys and has not committed; guest B buys ━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r::jsonb ->> 'ok' from extensions.dblink('race_a', pg_temp.buy('a', '1')) as t(r text)),
  'true', 'guest A takes the Small of the older advance (not committed yet)');
select is(pg_temp.adv('RACE-7718-1'), 'selling:0:26666',
  'no other session sees A''s credit taken yet: a buy that only read the advance would take the same face');

do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.buy('b', '2')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'guest B''s buy, started while A''s is in flight, waits on the place''s lock');
select is(extensions.dblink_is_busy('race_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select r::jsonb ->> 'ok' from extensions.dblink_get_result('race_b') as t(r text)),
  'true', 'once A commits, guest B''s buy goes through');
select is(array[pg_temp.adv('RACE-7718-1'), pg_temp.adv('RACE-7718-2')], array['sold_out:26666:0', 'sold_out:26666:0'],
  'each advance sold exactly its face: B''s Small came whole out of the second, never out of the first again');
select is(
  (select count(distinct special_advance_id) || ':' || count(*) from public.wallet_purchases where place_id = pg_temp.place()),
  '2:2', 'two purchases, on two advances');

-- ━━━ One Small comes back; guests C and D race for it ━━━━━━━━━━━━━━━━━━━━━

-- The release the settle cron and the card step do (purchases.ts releasePurchase).
update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
 where place_id = pg_temp.place() and consumer_id = pg_temp.guest('a');
select is(array[pg_temp.adv('RACE-7718-1'), pg_temp.adv('RACE-7718-2')], array['selling:0:26666', 'sold_out:26666:0'],
  'A''s payment fails: its credit is back in the first advance, the last Small the place has');

-- A fresh session for the second buyer: the old one still holds its answer's tail.
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
truncate race_b;
insert into race_b select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r::jsonb ->> 'ok' from extensions.dblink('race_a', pg_temp.buy('c', '3')) as t(r text)),
  'true', 'guest C takes the last Small (not committed yet)');
do $$ begin perform extensions.dblink_send_query('race_b', pg_temp.buy('d', '4')); end; $$;
select ok(pg_temp.waits_for_lock((select pid from race_b)), 'guest D''s buy waits on the place''s lock');
do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;
select is(
  (select concat_ws(':', r::jsonb ->> 'ok', r::jsonb ->> 'code', r::jsonb ->> 'left_count')
     from extensions.dblink_get_result('race_b') as t(r text)),
  'false:special_sold_out:0', 'once C commits, guest D is refused: sold out, none left');
select is(
  (select array[pg_temp.adv('RACE-7718-1'), pg_temp.adv('RACE-7718-2'),
                (select count(*)::text from public.wallet_purchases
                  where place_id = pg_temp.place() and status in ('opening', 'open')),
                (select count(*)::text from public.wallet_purchases
                  where place_id = pg_temp.place() and consumer_id = pg_temp.guest('d'))]),
  array['sold_out:26666:0', 'sold_out:26666:0', '2', '0'],
  'exactly one of the two took it: each advance holds one Small, and D has no row');

-- ━━━ Leave nothing behind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.sweep();
update public.app_config c
   set money_config = case when s.was is null then c.money_config - 'collect_special_share'
                           else c.money_config || jsonb_build_object('collect_special_share', s.was) end
  from race_switch s
 where c.id = 1;
do $$
begin
  perform extensions.dblink_disconnect('race_a');
  perform extensions.dblink_disconnect('race_b');
  if not (select was_installed from race_ext) then drop extension dblink; end if;
end;
$$;

select * from finish();
