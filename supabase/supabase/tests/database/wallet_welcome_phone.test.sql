-- MESITA-5783 — one Welcome per verified phone number per place (Genesis C1,
-- point 8): a second account on the same phone cannot repeat it.
-- wallet_purchases.welcome_phone_hash holds the keyed hash of the buyer's
-- verified phone on a Welcome opened under the Welcome rules;
-- wallet_purchases_welcome_phone_once_idx allows one live Welcome per place
-- and hash; wallet_open_purchase checks it inside the place's advisory lock.
-- This file runs the two-account race for real: two more database sessions
-- (dblink), account A's Welcome left uncommitted while account B's starts.
--
-- NOT wrapped in begin/rollback, like wallet_welcome_race.test.sql: the
-- other two sessions only see committed rows, so the fixtures are committed
-- and deleted at the end (and at the start, for a run that died halfway).
-- Every id ends in 5783.

-- ── Local stack only (MESITA-5593) ──
-- This file commits rows, so it must never run on production. It stops here,
-- before it creates anything, unless BOTH are true of the server:
--   · it does not serve TLS (`ssl` is off). The local stack's Postgres has no
--     certificate; the cloud project's always has one;
--   · it answers on a socket, loopback or a private address (Docker's).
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
    raise exception 'wallet_welcome_phone.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

-- Places 1 and 2; accounts a and b (the same phone, one after the other),
-- c (the same phone again, later), d (another phone).
create function pg_temp.sweep() returns void language sql as $$
  select set_config('mesita.reset', 'on', true);  -- a signed credit line refuses deletes otherwise (MESITA-6197)
  delete from public.wallet_purchases where place_id in ('00000000-0000-4000-8000-000000015783', '00000000-0000-4000-8000-000000025783');
  delete from public.place_credit_lines where place_id in ('00000000-0000-4000-8000-000000015783', '00000000-0000-4000-8000-000000025783');
  delete from public.places where id in ('00000000-0000-4000-8000-000000015783', '00000000-0000-4000-8000-000000025783');
  delete from public.consumers where id in ('00000000-0000-4000-8000-0000000a5783', '00000000-0000-4000-8000-0000000b5783',
    '00000000-0000-4000-8000-0000000c5783', '00000000-0000-4000-8000-0000000d5783');
  delete from auth.users where id in ('00000000-0000-4000-8000-0000000a5783', '00000000-0000-4000-8000-0000000b5783',
    '00000000-0000-4000-8000-0000000c5783', '00000000-0000-4000-8000-0000000d5783');
$$;

-- The other sessions reach this same server by the address this one came in
-- on. postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- Two phone hashes, as welcomePhoneHash makes them: 64 lowercase hex.
create function pg_temp.phone(p_n integer) returns text language sql as $$
  select md5('mesita-5783-phone-' || p_n) || md5('mesita-5783-phone-' || p_n || '-2');
$$;

-- One Welcome buy at a place, as text: the Welcome rules on, p_hash the
-- buyer's phone hash (null: none sent). p_follower adds a Small to the basket.
create function pg_temp.buy(p_guest text, p_place text, p_request text, p_hash text, p_rules boolean, p_follower boolean)
returns text language sql as $$
  select format(
    $q$select public.wallet_open_purchase(
         jsonb_build_object('consumer_id', %L, 'place_id', %L,
           'amount_cents', 10000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5783',
           'voucher', 'voucher_welcome', 'bonus_cents', 5000, 'application_fee_cents', 500,
           'request_id', %L, 'pay_source', 'card') || %L::jsonb,
         %L::jsonb, null)::text$q$,
    p_guest, p_place, p_request,
    (case when p_rules then '{"welcome_rules": true}'::jsonb else '{}'::jsonb end)
      || (case when p_hash is not null then jsonb_build_object('welcome_phone_hash', p_hash) else '{}'::jsonb end),
    case when p_follower then jsonb_build_array(jsonb_build_object('consumer_id', p_guest, 'place_id', p_place,
           'amount_cents', 10000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5783',
           'voucher', 'voucher_200', 'bonus_cents', 1000, 'application_fee_cents', 500, 'pay_source', 'card'))
         else '[]'::jsonb end);
$$;

-- The same buy, run in this session; "ok" or the refusal's code.
create function pg_temp.answer(p_guest text, p_place text, p_request text, p_hash text, p_rules boolean, p_follower boolean)
returns text language plpgsql as $$
declare
  v text;
begin
  execute pg_temp.buy(p_guest, p_place, p_request, p_hash, p_rules, p_follower) into v;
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

select plan(20);

select pg_temp.sweep();

-- ━━━ The schema ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_column('public', 'wallet_purchases', 'welcome_phone_hash', 'wallet_purchases has welcome_phone_hash');
select col_is_null('public', 'wallet_purchases', 'welcome_phone_hash', 'and it is nullable (every row from before reads NULL)');
select ok(
  (select indisunique from pg_index where indexrelid = 'public.wallet_purchases_welcome_phone_once_idx'::regclass)
  and (select pg_get_expr(indpred, indrelid) from pg_index where indexrelid = 'public.wallet_purchases_welcome_phone_once_idx'::regclass)
      like '%voucher_welcome%expired%failed%welcome_phone_hash IS NOT NULL%',
  'one live Welcome per place and phone hash: a unique index on live Welcome rows with a hash');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5783'), ('00000000-0000-4000-8000-0000000b5783'),
  ('00000000-0000-4000-8000-0000000c5783'), ('00000000-0000-4000-8000-0000000d5783');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5783'), ('00000000-0000-4000-8000-0000000b5783'),
  ('00000000-0000-4000-8000-0000000c5783'), ('00000000-0000-4000-8000-0000000d5783');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015783', 'mesita-5783-first', 'active', 'ready', 'MXN', 'One Phone Here'),
  ('00000000-0000-4000-8000-000000025783', 'mesita-5783-other', 'active', 'ready', 'MXN', 'Another Place');
-- Room for every buy below: the limit is never the reason here.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
select p, false, gen_random_uuid(), 'mxn', 'manual', 10000000, 500, 500, 500,
       'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now()
  from unnest(array['00000000-0000-4000-8000-000000015783', '00000000-0000-4000-8000-000000025783']::uuid[]) p;

-- The column never holds a number: only 64 hex, only on a Welcome.
select throws_ok(
  $$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, welcome_phone_hash)
    values ('00000000-0000-4000-8000-0000000d5783', '00000000-0000-4000-8000-000000025783', 10000, 'mxn', 'opening', false,
            'acct_test_5783', 'voucher_welcome', 5000, 500, '+528125680835')$$,
  '23514', null, 'a phone number in clear is refused: the column holds a 64-hex hash or nothing');
select throws_ok(
  format($$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode, stripe_account_id,
                                                voucher, bonus_cents, application_fee_cents, welcome_phone_hash)
           values ('00000000-0000-4000-8000-0000000d5783', '00000000-0000-4000-8000-000000025783', 10000, 'mxn', 'opening', false,
                   'acct_test_5783', 'voucher_200', 1000, 500, %L)$$, pg_temp.phone(1)),
  '23514', null, 'a hash on a voucher that is not Welcome is refused');

-- (dblink's own answers stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('race_a', pg_temp.conn());
  perform extensions.dblink_connect('race_b', pg_temp.conn());
end;
$$;
create temp table race_b as
  select pid from extensions.dblink('race_b', 'select pg_backend_pid()') as t(pid integer);

-- ━━━ Two accounts, one phone, two Welcome buys at once ━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform extensions.dblink_exec('race_a', 'begin'); end; $$;
select is(
  (select r::jsonb ->> 'ok' from extensions.dblink('race_a',
     pg_temp.buy('00000000-0000-4000-8000-0000000a5783', '00000000-0000-4000-8000-000000015783',
                 '00000000-0000-4000-8000-0000001a5783', pg_temp.phone(1), true, false)) as t(r text)),
  'true', 'account A''s Welcome opens (not committed yet)');

do $$
begin
  perform extensions.dblink_send_query('race_b',
    pg_temp.buy('00000000-0000-4000-8000-0000000b5783', '00000000-0000-4000-8000-000000015783',
                '00000000-0000-4000-8000-0000001b5783', pg_temp.phone(1), true, false));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from race_b)),
  'account B''s Welcome on the same phone, started while A''s is in flight, waits on the place''s lock');
select is(extensions.dblink_is_busy('race_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('race_a', 'commit'); end; $$;

select is(
  (select (r::jsonb ->> 'ok') || ':' || (r::jsonb ->> 'code') from extensions.dblink_get_result('race_b') as t(r text)),
  'false:welcome_used', 'once A commits, B is refused with welcome_used');
select is(
  (select count(*)::integer from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015783' and voucher = 'voucher_welcome'),
  1, 'exactly one Welcome was opened at the place');
select is(
  (select welcome_phone_hash from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015783' and consumer_id = '00000000-0000-4000-8000-0000000a5783'),
  pg_temp.phone(1), 'A''s Welcome row carries the phone''s hash');

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5783', '00000000-0000-4000-8000-000000025783',
                 '00000000-0000-4000-8000-0000002b5783', pg_temp.phone(1), true, false),
  'ok', 'B can still buy Welcome at another place');
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000d5783', '00000000-0000-4000-8000-000000015783',
                 '00000000-0000-4000-8000-0000001d5783', pg_temp.phone(2), true, false),
  'ok', 'another phone buys Welcome at the first place');

-- The index holds even for a write that skips the function.
select throws_ok(
  format($$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode, stripe_account_id,
                                                voucher, bonus_cents, application_fee_cents, welcome_phone_hash)
           values ('00000000-0000-4000-8000-0000000c5783', '00000000-0000-4000-8000-000000015783', 10000, 'mxn', 'opening', false,
                   'acct_test_5783', 'voucher_welcome', 5000, 500, %L)$$, pg_temp.phone(1)),
  '23505', null, 'a second live Welcome at the place under the same phone hash is refused by the index');

-- ━━━ An expired or failed Welcome frees the phone ━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.wallet_purchases set status = 'expired', updated_at = now()
 where place_id = '00000000-0000-4000-8000-000000015783' and consumer_id = '00000000-0000-4000-8000-0000000a5783';
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000b5783', '00000000-0000-4000-8000-000000015783',
                 '00000000-0000-4000-8000-0000003b5783', pg_temp.phone(1), true, false),
  'ok', 'A''s Welcome expired: B on the same phone buys Welcome at the first place');

update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
 where place_id = '00000000-0000-4000-8000-000000015783' and consumer_id = '00000000-0000-4000-8000-0000000b5783';
select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000c5783', '00000000-0000-4000-8000-000000015783',
                 '00000000-0000-4000-8000-0000001c5783', pg_temp.phone(1), true, false),
  'ok', 'B''s Welcome failed: C on the same phone buys Welcome at the first place');

-- ━━━ A basket: the hash goes on the Welcome row only ━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000d5783', '00000000-0000-4000-8000-000000025783',
                 '00000000-0000-4000-8000-0000002d5783', pg_temp.phone(2), true, true),
  'ok', 'a Welcome and a Small in one basket open');
select is(
  (select array_agg(voucher || ':' || coalesce(welcome_phone_hash = pg_temp.phone(2), false)::text order by voucher)
     from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000025783' and consumer_id = '00000000-0000-4000-8000-0000000d5783'),
  array['voucher_200:false', 'voucher_welcome:true'], 'the Welcome row carries the hash; the Small row carries none');

-- ━━━ Without the Welcome rules, nothing reads or writes the column ━━━━━━━━━━

select is(
  pg_temp.answer('00000000-0000-4000-8000-0000000a5783', '00000000-0000-4000-8000-000000025783',
                 '00000000-0000-4000-8000-0000002a5783', pg_temp.phone(2), false, false),
  'ok', 'a caller that does not ask for the Welcome rules is not refused on a phone that holds this place''s Welcome');
select is(
  (select welcome_phone_hash from public.wallet_purchases
    where request_id = '00000000-0000-4000-8000-0000002a5783'),
  null, 'and its row stores no hash, even when one was sent');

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
