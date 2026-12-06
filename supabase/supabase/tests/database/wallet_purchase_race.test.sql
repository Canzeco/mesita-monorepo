-- MESITA-5552 — two guests, one remaining slot, one success (Genesis B4).
-- wallet_open_purchase checks the place's credit limit and writes the buy's
-- rows under one per-place advisory lock, so two buys at once cannot both
-- take the last slot. This file runs the race for real: two more database
-- sessions (dblink), guest A's buy left uncommitted while guest B's starts.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so the fixtures are committed and deleted at the
-- end (and at the start, for a run that died halfway). Every id ends in 5552.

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
    raise exception 'wallet_purchase_race.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

create function pg_temp.sweep() returns void language sql as $$
  select set_config('mesita.reset', 'on', true);  -- a signed credit line refuses deletes otherwise (MESITA-6197)
  delete from public.wallet_purchases where place_id = '00000000-0000-4000-8000-000000015552';
  delete from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000015552';
  delete from public.places where id = '00000000-0000-4000-8000-000000015552';
  delete from public.consumers where id in ('00000000-0000-4000-8000-0000000a5552', '00000000-0000-4000-8000-0000000b5552');
  delete from auth.users where id in ('00000000-0000-4000-8000-0000000a5552', '00000000-0000-4000-8000-0000000b5552');
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One guest's Big (price 10,000 + bonus 5,000 MXN) at the place, as text.
-- MESITA-5842: guest B pays with Apple Pay or Google Pay (pay_source
-- 'express'): a wallet buy takes the same lock and the same room.
create function pg_temp.buy(p_guest text, p_request text, p_source text default 'card') returns text language sql as $$
  select format(
    $q$select public.wallet_open_purchase(
         jsonb_build_object('consumer_id', %L, 'place_id', '00000000-0000-4000-8000-000000015552',
           'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5552',
           'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
           'request_id', %L, 'pay_source', %L),
         '[]'::jsonb, 1500000)::text$q$, p_guest, p_request, p_source);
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

select plan(8);

select pg_temp.sweep();

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5552'), ('00000000-0000-4000-8000-0000000b5552');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5552'), ('00000000-0000-4000-8000-0000000b5552');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015552', 'mesita-5552-race', 'active', 'ready', 'MXN', 'One Slot Left');
-- The limit is exactly one Big: one slot.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000015552', false, gen_random_uuid(), 'MXN', 'manual', 1500000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());

select is(
  public.place_credit_limit('00000000-0000-4000-8000-000000015552', false)
    - public.wallet_place_outstanding('00000000-0000-4000-8000-000000015552', 'MXN', false),
  1500000::bigint, 'the place has room for exactly one Big');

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
  (select r::jsonb ->> 'ok' from extensions.dblink('race_a',
     pg_temp.buy('00000000-0000-4000-8000-0000000a5552', '00000000-0000-4000-8000-0000000c5552')) as t(r text)),
  'true', 'guest A takes the last slot (not committed yet)');
select is(
  public.wallet_place_outstanding('00000000-0000-4000-8000-000000015552', 'MXN', false), 0,
  'no other session sees A''s hold yet: a buy that only read the outstanding credit would pass');

do $$
begin
  perform extensions.dblink_send_query('race_b',
    pg_temp.buy('00000000-0000-4000-8000-0000000b5552', '00000000-0000-4000-8000-0000000d5552', 'express'));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'guest B''s wallet buy, started while A''s card buy is in flight, waits on the place''s lock');
select is(extensions.dblink_is_busy('race_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select (r::jsonb ->> 'ok') || ':' || (r::jsonb ->> 'code') from extensions.dblink_get_result('race_b') as t(r text)),
  'false:place_cap', 'once A commits, guest B''s wallet buy is refused with place_cap');
select is(
  (select array_agg(consumer_id::text) from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015552'),
  array['00000000-0000-4000-8000-0000000a5552'], 'exactly one purchase was opened, guest A''s');

-- ━━━ A failed payment gives the slot back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The release the settle cron and the card step do (purchases.ts releasePurchase).
update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
 where place_id = '00000000-0000-4000-8000-000000015552' and status in ('opening', 'open');
-- A fresh session for B: the old one still holds the refused answer's tail.
do $$
begin
  perform extensions.dblink_disconnect('race_b');
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
select is(
  (select r::jsonb ->> 'ok' from extensions.dblink('race_b',
     pg_temp.buy('00000000-0000-4000-8000-0000000b5552', '00000000-0000-4000-8000-0000000e5552', 'express')) as t(r text)),
  'true', 'after A''s payment fails, guest B can buy the slot with a wallet');

-- ━━━ Leave nothing behind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.sweep();
do $$
begin
  perform extensions.dblink_disconnect('race_a');
  perform extensions.dblink_disconnect('race_b');
  if not (select was_installed from race_ext) then drop extension dblink; end if;
end;
$$;

select * from finish();
