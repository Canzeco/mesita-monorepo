-- MESITA-6195 — two sends racing on one guest's balance cannot gift credit
-- the dispute window still holds. wallet_send_credit reads the guest's
-- spendable credit and their purchases inside the window under wallet_lock,
-- so two real sessions (dblink) sending at once meet in line. A guest has an
-- old MX$100 voucher (giftable) and a MX$200 voucher with its MX$20 bonus
-- bought just now (inside the window, not giftable): MX$100 giftable of
-- MX$320. Two sends of MX$60 give exactly one gift and one `insufficient`,
-- never both: first with one send held open inside its transaction (the
-- second is seen WAITING), then for six guests with both sent at the same
-- moment. Every guest ends with one gift of MX$60, MX$40 giftable and the
-- MX$220 of fresh credit untouched.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 6195. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.
--
-- The window is 0 in production (MESITA-7218): this file sets it to 90 days
-- for the run and puts the stored settings back at the end.
--
-- The rule's effects, to the cent, are in wallet_gift.test.sql.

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
    raise exception 'wallet_gift_dispute_window_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000026195';
begin
  perform set_config('mesita.reset', 'on', true);  -- the ledger refuses deletes otherwise (MESITA-5964)
  delete from public.wallet_entries where place_id = p;
  delete from public.wallet_gifts where place_id = p;
  delete from public.wallet_purchases where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___6195';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___6195';
end $$;
select pg_temp.clean();

create temp table money_before as select money_config from public.app_config where id = 1;
update public.app_config set money_config = coalesce(money_config, '{}'::jsonb) || '{"gift_dispute_window_days": 90}'::jsonb where id = 1;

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
      perform dblink_connect('probe6195', c);
      perform dblink_disconnect('probe6195');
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
  ('00000000-0000-4000-8000-000000026195', 'mesita-6195-gift-race', 'active', 'generating', 'MXN', 'Gift Race Probe');
update public.place_google set google_name = 'Gift Race Probe' where place_id = '00000000-0000-4000-8000-000000026195';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '6195')::uuid; $$;
-- A new guest: an old MX$100 voucher (no bonus), a MX$200 + MX$20 bonus one
-- bought now.
create function pg_temp.guest_new(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  p uuid := '00000000-0000-4000-8000-000000026195';
  old_id uuid := ('00000000-0000-4000-8000-0000' || (8000 + p_n)::text || '6195')::uuid;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (old_id, g, p, 10000, 'mxn', 'open', 'acct_test_6195c', 'voucher_200', 0, 500, 'cs_test_6195c_old_' || p_n),
         (g, g, p, 20000, 'mxn', 'open', 'acct_test_6195c', 'voucher_200', 2000, 1000, 'cs_test_6195c_new_' || p_n);
  perform public.wallet_credit_purchase(old_id, 'pi_test_6195c_old_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  perform public.wallet_credit_purchase(g, 'pi_test_6195c_new_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  update public.wallet_purchases set paid_at = now() - interval '200 days' where id = old_id;
  return g;
end $$;

-- ── The calls, as text another session runs ──
create function pg_temp.send(p_n integer, p_k integer, p_cents integer) returns text language sql as $$
  select format('select public.wallet_send_credit(%L, %L, %s, %L, false, %L, %L)',
                pg_temp.guest(p_n), '00000000-0000-4000-8000-000000026195', p_cents, 'mxn',
                ('00000000-0000-4000-8000-0000' || (7000 + p_n)::text || '619' || p_k::text)::uuid,
                repeat(md5('gift6195-' || p_n || '-' || p_k), 2)); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a6195', 'b6195'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a6195', 'b6195'] loop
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
begin
  perform pg_temp.dial();
  perform dblink_exec('a6195', 'begin');
  select r into a from dblink('a6195', p_first) as t(r jsonb);
  perform dblink_send_query('b6195', p_second);
  perform pg_sleep(0.5);
  v_busy := dblink_is_busy('b6195');
  perform dblink_exec('a6195', 'commit');
  select r into b from dblink_get_result('b6195') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('first', a, 'second', b, 'waited', v_busy = 1);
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
    perform dblink_send_query('b6195', p_other);
    perform dblink_send_query('a6195', p_one);
  else
    perform dblink_send_query('a6195', p_one);
    perform dblink_send_query('b6195', p_other);
  end if;
  select r into a from dblink_get_result('a6195') as t(r jsonb);
  select r into b from dblink_get_result('b6195') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', coalesce(p->'first'->>'outcome', p->'first'->>'code'), '>',
              coalesce(p->'second'->>'outcome', p->'second'->>'code'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;
-- How a guest stands: gifts|their sum|available|spendable. 32000 - one MX$60 gift = 26000.
create function pg_temp.stands(p_n integer) returns text language sql as $$
  select concat_ws('|',
    (select count(*) from public.wallet_gifts g where g.sender_id = pg_temp.guest(p_n)),
    (select coalesce(sum(g.amount_cents), 0) from public.wallet_gifts g where g.sender_id = pg_temp.guest(p_n)),
    v.available_cents, v.spendable_cents)
  from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000026195', 'mxn', false) v; $$;

create temp table s (n integer primary key, r jsonb);
insert into s (n) select g from generate_series(1, 1) g;
select pg_temp.guest_new(g) from generate_series(1, 8) g;

-- ── One send held open, the other waits ──
select is((select pg_temp.stands(1)), '0|0|32000|32000', 'a guest with MX$320, MX$220 of it bought just now');
select is(
  (select public.wallet_send_credit(pg_temp.guest(1), '00000000-0000-4000-8000-000000026195', 10001, 'mxn', false,
                                    '00000000-0000-4000-8000-000000007001', repeat('9', 64)) ->> 'code'),
  'insufficient', 'MX$100.01 is refused: only the old MX$100 voucher is giftable');
select is(
  (select public.wallet_send_credit(pg_temp.guest(1), '00000000-0000-4000-8000-000000026195', 10001, 'mxn', false,
                                    '00000000-0000-4000-8000-000000007001', repeat('9', 64)) ->> 'spendable_cents'),
  '10000', 'and the answer says what can be sent: MX$100');

update s set r = pg_temp.race(pg_temp.send(1, 1, 6000), pg_temp.send(1, 2, 6000)) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'sent > insufficient waited',
  'two sends of MX$60: the second waits for the first, then finds only MX$40 giftable');
select is((select pg_temp.stands(1)), '1|6000|26000|26000',
  'one gift of MX$60; MX$260 left, of which the MX$220 bought just now is still there');

-- ── Both sent at the same moment, six guests ──
create temp table f (n integer primary key, r jsonb);
insert into f (n) select g from generate_series(3, 8) g;
update f set r = pg_temp.at_once(pg_temp.send(n, 1, 6000), pg_temp.send(n, 2, 6000), n % 2 = 0);
select is((select string_agg(distinct r->>'error', ' · ') from f), null, 'two sends at the same moment, six guests: no call fails');
select is((select array_agg(distinct concat_ws(' ', r->'one'->>'outcome', r->'one'->>'code', r->'other'->>'outcome', r->'other'->>'code')) from f
            where (r->'one'->>'outcome') is not distinct from (r->'other'->>'outcome')),
  null, 'never two gifts and never two refusals: one of each');
select is((select array_agg(pg_temp.stands(n)) from f where pg_temp.stands(n) <> '1|6000|26000|26000'), null,
  'every guest ends with exactly one gift of MX$60 and the MX$220 bought just now untouched');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
update public.app_config set money_config = (select money_config from money_before) where id = 1;
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000026195')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___6195')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___6195')
  + (select count(*)::integer from public.wallet_gifts where place_id = '00000000-0000-4000-8000-000000026195'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
