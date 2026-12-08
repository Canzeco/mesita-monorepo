-- MESITA-5746 — Welcome is for a guest's first time at the place, and two
-- Welcome buys at once cannot both pass (Genesis C1).
-- wallet_open_purchase, asked with p_lead.welcome_rules = true, repeats the
-- first-timer check inside the place's advisory lock: no purchase there that
-- is paid or still being paid, no paid bill there; a gift received never
-- counts. This file runs the race for real: two more database sessions
-- (dblink), the guest's first Welcome left uncommitted while the second starts.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so the fixtures are committed and deleted at the
-- end (and at the start, for a run that died halfway). Every id ends in 5746.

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
    raise exception 'wallet_welcome_race.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

-- Places 1 and 2; guests a (the race), b (bought Small), c (paid a bill),
-- d (was given credit), e (the giver).
create function pg_temp.sweep() returns void language sql as $$
  select set_config('mesita.reset', 'on', true);  -- a signed credit line refuses deletes otherwise (MESITA-6197)
  delete from public.wallet_gifts where place_id in ('00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746');
  delete from public.wallet_purchases where place_id in ('00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746');
  delete from public.pay_bills where place_id in ('00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746');
  delete from public.place_credit_lines where place_id in ('00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746');
  delete from public.places where id in ('00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746');
  delete from public.consumers where id in ('00000000-0000-4000-8000-0000000a5746', '00000000-0000-4000-8000-0000000b5746',
    '00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-0000000d5746', '00000000-0000-4000-8000-0000000e5746');
  delete from auth.users where id in ('00000000-0000-4000-8000-0000000a5746', '00000000-0000-4000-8000-0000000b5746',
    '00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-0000000d5746', '00000000-0000-4000-8000-0000000e5746');
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One buy of one voucher at a place, as text. Welcome is MX$100 + MX$50;
-- Small MX$100 + MX$10. p_rules: the caller asks for the Welcome rules.
create function pg_temp.buy(p_guest text, p_place text, p_voucher text, p_request text, p_rules boolean) returns text language sql as $$
  select format(
    $q$select public.wallet_open_purchase(
         jsonb_build_object('consumer_id', %L, 'place_id', %L,
           'amount_cents', 10000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5746',
           'voucher', %L, 'bonus_cents', %s, 'application_fee_cents', 500,
           'request_id', %L, 'pay_source', 'card') || %L::jsonb,
         '[]'::jsonb, null)::text$q$,
    p_guest, p_place, p_voucher, case when p_voucher = 'voucher_welcome' then 5000 else 1000 end, p_request,
    case when p_rules then '{"welcome_rules": true}' else '{}' end);
$$;

-- The same buy, run in this session; "ok" or the refusal's code.
create function pg_temp.answer(p_guest text, p_place text, p_voucher text, p_request text, p_rules boolean) returns text
language plpgsql as $$
declare
  v text;
begin
  execute pg_temp.buy(p_guest, p_place, p_voucher, p_request, p_rules) into v;
  return case when (v::jsonb ->> 'ok')::boolean then 'ok' else v::jsonb ->> 'code' end;
end;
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

select plan(14);

select pg_temp.sweep();

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5746'), ('00000000-0000-4000-8000-0000000b5746'),
  ('00000000-0000-4000-8000-0000000c5746'), ('00000000-0000-4000-8000-0000000d5746'),
  ('00000000-0000-4000-8000-0000000e5746');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5746'), ('00000000-0000-4000-8000-0000000b5746'),
  ('00000000-0000-4000-8000-0000000c5746'), ('00000000-0000-4000-8000-0000000d5746'),
  ('00000000-0000-4000-8000-0000000e5746');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015746', 'mesita-5746-first', 'active', 'ready', 'MXN', 'First Time Here'),
  ('00000000-0000-4000-8000-000000025746', 'mesita-5746-other', 'active', 'ready', 'MXN', 'Another Place');
-- Room for every buy below: the limit is never the reason here.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
select p, false, gen_random_uuid(), 'mxn', 'manual', 10000000, 500, 500, 500,
       'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now()
  from unnest(array['00000000-0000-4000-8000-000000015746', '00000000-0000-4000-8000-000000025746']::uuid[]) p;

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ One first-timer, two Welcome buys at once ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r::jsonb ->> 'ok' from extensions.dblink('race_a',
     pg_temp.buy('00000000-0000-4000-8000-0000000a5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000001a5746', true)) as t(r text)),
  'true', 'the first Welcome buy opens (not committed yet)');

do $$
begin
  perform extensions.dblink_send_query('race_b',
    pg_temp.buy('00000000-0000-4000-8000-0000000a5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                '00000000-0000-4000-8000-0000002a5746', true));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'the second Welcome buy, started while the first is in flight, waits on the place''s lock');
select is(extensions.dblink_is_busy('race_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select (r::jsonb ->> 'ok') || ':' || (r::jsonb ->> 'code') from extensions.dblink_get_result('race_b') as t(r text)),
  'false:welcome_used', 'once the first commits, the second is refused with welcome_used');
select is(
  (select count(*)::integer from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015746' and consumer_id = '00000000-0000-4000-8000-0000000a5746'),
  1, 'exactly one Welcome was opened');

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000a5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000001a5746', true),
  'duplicate', 'the same request again is answered duplicate: the caller resumes its own purchase');

-- ━━━ Bought credit here before ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5746', '00000000-0000-4000-8000-000000015746', 'voucher_200',
                 '00000000-0000-4000-8000-0000001b5746', true),
  'ok', 'guest b buys Small here');
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000002b5746', true),
  'welcome_used', 'a guest who bought Small here is refused Welcome here');
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5746', '00000000-0000-4000-8000-000000025746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000003b5746', true),
  'ok', 'and can still buy Welcome at another place');

-- The release the settle cron and the card step do (purchases.ts releasePurchase).
update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
 where place_id = '00000000-0000-4000-8000-000000015746' and consumer_id = '00000000-0000-4000-8000-0000000b5746';
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000004b5746', true),
  'ok', 'a purchase that failed was never a first time: Welcome sells again');

-- ━━━ Paid a bill here before ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents, paid_at)
values ('00000000-0000-4000-8000-0000000f5746', '00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-000000015746',
        false, 'mxn', 'paid', 1, 10000, 0, '{}'::jsonb, repeat('a', 64), now() + interval '30 minutes',
        now() + interval '30 minutes', 'cash', 0, 10000, 0, now());
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000001c5746', true),
  'welcome_used', 'a guest who paid a bill here is refused Welcome here');
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-000000025746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000002c5746', true),
  'ok', 'and can still buy Welcome at another place');

-- ━━━ A gift received is not a purchase ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_gifts (sender_id, recipient_id, place_id, amount_cents, currency, livemode, token_hash,
                                 status, request_id, claimed_at)
values ('00000000-0000-4000-8000-0000000e5746', '00000000-0000-4000-8000-0000000d5746', '00000000-0000-4000-8000-000000015746',
        5000, 'mxn', false, repeat('5746', 16), 'claimed', gen_random_uuid(), now());
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000d5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000001d5746', true),
  'ok', 'a guest who was given credit here and never bought here buys Welcome');

-- ━━━ Without the key, the rule from before ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000c5746', '00000000-0000-4000-8000-000000015746', 'voucher_welcome',
                 '00000000-0000-4000-8000-0000003c5746', false),
  'ok', 'a caller that does not ask for the Welcome rules gets the old rule: a paid bill does not spend Welcome');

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
