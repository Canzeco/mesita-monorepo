-- MESITA-5848 — one open purchase per guest, place and voucher (Genesis B,
-- Buy Credits). wallet_open_purchase answers a new request_id with the
-- guest's open twin (same place, livemode and units, a row still opening,
-- open, or under review and never paid) and writes nothing; the caller
-- resumes it. A closed purchase never counts, and another voucher, basket,
-- place or guest is never a twin. The race runs for real: two more database
-- sessions (dblink), the first tap left uncommitted while the second starts.
--
-- NOT wrapped in begin/rollback like its neighbours: the other two sessions
-- only see committed rows, so the fixtures are committed and deleted at the
-- end (and at the start, for a run that died halfway). Every id ends in 5848.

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
    raise exception 'wallet_open_twin.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- dblink lives only in this throwaway database: no migration installs it.
create temp table race_ext as
  select exists (select 1 from pg_extension where extname = 'dblink') as was_installed;
create extension if not exists dblink with schema extensions;

-- Places 1 and 2; guests a (the rules), b (another guest), c (the race).
create function pg_temp.sweep() returns void language sql as $$
  select set_config('mesita.reset', 'on', true);  -- a signed credit line refuses deletes otherwise (MESITA-6197)
  delete from public.wallet_purchases where place_id in ('00000000-0000-4000-8000-000000015848', '00000000-0000-4000-8000-000000025848')
    and basket_lead_id is not null;
  delete from public.wallet_purchases where place_id in ('00000000-0000-4000-8000-000000015848', '00000000-0000-4000-8000-000000025848');
  delete from public.place_credit_lines where place_id in ('00000000-0000-4000-8000-000000015848', '00000000-0000-4000-8000-000000025848');
  delete from public.places where id in ('00000000-0000-4000-8000-000000015848', '00000000-0000-4000-8000-000000025848');
  delete from public.consumers where id in ('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-0000000b5848',
    '00000000-0000-4000-8000-0000000c5848');
  delete from auth.users where id in ('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-0000000b5848',
    '00000000-0000-4000-8000-0000000c5848');
$$;

-- The other sessions reach this same server by the address this one came in
-- on (never loopback: a role that is not a superuser may only open a dblink
-- that the server asks a password for). postgres/postgres is the local stack.
create function pg_temp.conn() returns text language sql as $$
  select format('host=%s port=%s dbname=%s user=%s password=postgres',
                coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432),
                current_database(), current_user);
$$;

-- One buy at a place, as text: the lead voucher and p_followers more units
-- of the same voucher (a basket). Small is MX$100 + MX$10, Medium MX$1,000 +
-- MX$150.
create function pg_temp.buy(p_guest text, p_place text, p_voucher text, p_request text, p_followers integer default 0)
returns text language sql as $$
  with u as (
    select jsonb_build_object('consumer_id', p_guest, 'place_id', p_place,
             'amount_cents', case when p_voucher = 'voucher_1000' then 100000 else 10000 end,
             'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5848', 'voucher', p_voucher,
             'bonus_cents', case when p_voucher = 'voucher_1000' then 15000 else 1000 end,
             'application_fee_cents', 500, 'pay_source', 'card') as unit
  )
  select format($q$select public.wallet_open_purchase(%L::jsonb, %L::jsonb, null)::text$q$,
                (select unit || jsonb_build_object('request_id', p_request) from u),
                (select coalesce(jsonb_agg(unit), '[]'::jsonb) from u, generate_series(1, p_followers)));
$$;

-- The same buy, run in this session: the whole answer.
create function pg_temp.answer(p_guest text, p_place text, p_voucher text, p_request text, p_followers integer default 0)
returns jsonb language plpgsql as $$
declare
  v text;
begin
  execute pg_temp.buy(p_guest, p_place, p_voucher, p_request, p_followers) into v;
  return v::jsonb;
end;
$$;

-- "ok", or the refusal's code, with "+twin" when it names an open twin.
create function pg_temp.word(p jsonb) returns text language sql as $$
  select case when (p ->> 'ok')::boolean then 'ok'
              else (p ->> 'code') || case when p ? 'purchase_id' then '+twin' else '' end end;
$$;

-- Guest a's rows at place 1.
create function pg_temp.rows_a() returns integer language sql as $$
  select count(*)::integer from public.wallet_purchases
   where place_id = '00000000-0000-4000-8000-000000015848' and consumer_id = '00000000-0000-4000-8000-0000000a5848';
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

select plan(23);

select pg_temp.sweep();

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5848'), ('00000000-0000-4000-8000-0000000b5848'), ('00000000-0000-4000-8000-0000000c5848');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a5848'), ('00000000-0000-4000-8000-0000000b5848'), ('00000000-0000-4000-8000-0000000c5848');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015848', 'mesita-5848-one', 'active', 'ready', 'MXN', 'One Open Purchase'),
  ('00000000-0000-4000-8000-000000025848', 'mesita-5848-two', 'active', 'ready', 'MXN', 'Another Place');
-- Room for every buy below: the limit is never the reason here.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
select p, false, gen_random_uuid(), 'MXN', 'manual', 10000000, 500, 500, 500,
       'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now()
  from unnest(array['00000000-0000-4000-8000-000000015848', '00000000-0000-4000-8000-000000025848']::uuid[]) p;

create temp table first_buy as
  select (pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                         '00000000-0000-4000-8000-0000001a5848') ->> 'purchase_id')::uuid as id;

-- ━━━ A new request_id while the first is open ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok((select id from first_buy) is not null, 'guest a opens a Small here');
create temp table second_tap as
  select pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                        '00000000-0000-4000-8000-0000002a5848') as r;
select is(pg_temp.word((select r from second_tap)), 'duplicate+twin',
  'a second Small with a new request_id while the first is opening is answered the first (a reload forgot the id)');
select is(((select r from second_tap) ->> 'purchase_id')::uuid, (select id from first_buy),
  'the answer names the open purchase, so the caller resumes it');
select is(pg_temp.rows_a(), 1, 'and opens no row');
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000001a5848')),
  'duplicate', 'the same request_id again is answered duplicate, as before: the caller reads its own row');

update public.wallet_purchases set status = 'open', stripe_payment_intent_id = 'pi_test_5848', updated_at = now()
 where id = (select id from first_buy);
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000003a5848')),
  'duplicate+twin', 'while its PaymentIntent is open, a new tap is answered the same purchase');

-- The settle gave up: under review, never paid (MESITA-5611).
update public.wallet_purchases set status = 'needs_review', updated_at = now() where id = (select id from first_buy);
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000004a5848')),
  'duplicate+twin', 'under review and never paid, it still answers: the guest cannot be charged twice for one intent');
select is(pg_temp.rows_a(), 1, 'three taps, one purchase');

-- ━━━ Not a twin ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_1000',
                              '00000000-0000-4000-8000-0000005a5848')),
  'ok', 'a different voucher at the same place opens');
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000025848', 'voucher_200',
                              '00000000-0000-4000-8000-0000006a5848')),
  'ok', 'the same voucher at another place opens');
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000b5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000001b5848')),
  'ok', 'another guest''s Small at the same place opens');
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000007a5848', 1)),
  'ok', 'a basket of two Smalls is other units than one Small: it opens');

-- ━━━ A basket's twin ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table basket_twin as
  select pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                        '00000000-0000-4000-8000-0000008a5848', 1) as r;
select is(pg_temp.word((select r from basket_twin)), 'duplicate+twin', 'the same two Smalls again are answered the open basket');
select is(
  ((select r from basket_twin) ->> 'purchase_id')::uuid,
  (select id from public.wallet_purchases where request_id = '00000000-0000-4000-8000-0000007a5848'),
  'by its lead');
-- A basket whose lead was paid while a follower is still open is still being paid.
update public.wallet_purchases set status = 'paid', paid_at = now(), updated_at = now()
 where request_id = '00000000-0000-4000-8000-0000007a5848';
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-0000009a5848', 1)),
  'duplicate+twin', 'a paid lead with a follower still open is still open');

-- ━━━ Closed: the guest buys the same voucher again ━━━━━━━━━━━━━━━━━━━━━━━━━

-- Under review after it was paid (a refund the credit could not cover): paid.
update public.wallet_purchases set paid_at = now(), updated_at = now() where id = (select id from first_buy);
create temp table again as
  select pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                        '00000000-0000-4000-8000-00000010a848') as r;
select is(pg_temp.word((select r from again)), 'ok', 'once the first was paid, the same Small opens again: a second buy on purpose');
-- The settle's release of that second one (purchases.ts releasePurchase).
update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
 where id = ((select r from again) ->> 'purchase_id')::uuid;
select is(
  pg_temp.word(pg_temp.answer('00000000-0000-4000-8000-0000000a5848', '00000000-0000-4000-8000-000000015848', 'voucher_200',
                              '00000000-0000-4000-8000-00000011a848')),
  'ok', 'a failed purchase is closed too: a new tap opens a new purchase');
select is(
  (select count(*)::integer from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015848' and consumer_id = '00000000-0000-4000-8000-0000000a5848'
      and voucher = 'voucher_200' and basket_lead_id is null and request_id is not null
      and status in ('opening', 'open')),
  1, 'and only that one is open now');

-- ━━━ Two taps at once ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- (dblink's own answers, OK and BEGIN, stay out of the TAP stream: perform.)
do $$
begin
  perform extensions.dblink_connect('twin_a', pg_temp.conn());
  perform extensions.dblink_connect('twin_b', pg_temp.conn());
end;
$$;
create temp table twin_b as
  select pid from extensions.dblink('twin_b', 'select pg_backend_pid()') as t(pid integer);

do $$ begin perform extensions.dblink_exec('twin_a', 'begin'); end; $$;
create temp table race_first as
  select (r::jsonb ->> 'purchase_id')::uuid as id from extensions.dblink('twin_a',
    pg_temp.buy('00000000-0000-4000-8000-0000000c5848', '00000000-0000-4000-8000-000000015848', 'voucher_1000',
                '00000000-0000-4000-8000-0000001c5848')) as t(r text);
select ok((select id from race_first) is not null, 'guest c''s first tap opens a Medium (not committed yet)');

do $$
begin
  perform extensions.dblink_send_query('twin_b',
    pg_temp.buy('00000000-0000-4000-8000-0000000c5848', '00000000-0000-4000-8000-000000015848', 'voucher_1000',
                '00000000-0000-4000-8000-0000002c5848'));
end;
$$;
select ok(pg_temp.waits_for_lock((select pid from twin_b)),
  'the second tap, with its own request_id, waits on the place''s lock');
select is(extensions.dblink_is_busy('twin_b'), 1, 'and has not answered');

do $$ begin perform extensions.dblink_exec('twin_a', 'commit'); end; $$;

select is(
  (select (r::jsonb ->> 'code') || ':' || (r::jsonb ->> 'purchase_id') from extensions.dblink_get_result('twin_b') as t(r text)),
  'duplicate:' || (select id from race_first)::text,
  'once the first commits, the second is answered the first purchase');
select is(
  (select count(*)::integer from public.wallet_purchases
    where place_id = '00000000-0000-4000-8000-000000015848' and consumer_id = '00000000-0000-4000-8000-0000000c5848'),
  1, 'two taps at once opened one purchase');

-- ━━━ Leave nothing behind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.sweep();
do $$
begin
  perform extensions.dblink_disconnect('twin_a');
  perform extensions.dblink_disconnect('twin_b');
  if not (select was_installed from race_ext) then drop extension dblink; end if;
end;
$$;

select * from finish();
