-- MESITA-5710 (Genesis E1) — two waiter-code checks of one bill at once. Two
-- real sessions (dblink) meet on one bill:
--   · two wrong tries at once count as two;
--   · two wrong tries on a bill with one try left: only one is the last try,
--     and the count stops at the limit;
--   · the last wrong try and the right code at once: the bill is locked or it
--     has its code, never a locked bill with a code;
--   · the right code twice: stamped once.
-- Each pair is run with the first call held open inside its transaction, so
-- the second is seen WAITING for it (pay_bill_lock), and then again with both
-- sent at the same moment.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbour place_waiter_codes.test.sql: it commits its
-- fixtures and deletes them at the end, and deletes any left by a run that
-- died before starting. Every id ends in 5710. Nothing here changes the schema
-- or a function; dblink is installed for the run and dropped after if it was
-- not there. The scaffold is pay_bill_credits_concurrent.test.sql's.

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
    raise exception 'place_waiter_codes_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
declare p uuid := '00000000-0000-4000-8000-000000025710';
begin
  delete from public.pay_bills where place_id = p;
  delete from public.place_waiter_codes where place_id = p;
  delete from public.places where id = p;
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___5710';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___5710';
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
      perform dblink_connect('probe5710', c);
      perform dblink_disconnect('probe5710');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(21);

-- ── The fixtures, committed ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000025710', 'mesita-5710-concurrent', 'active', 'generating', 'MXN', 'Code Probe');

create function pg_temp.h(p_code text) returns text language sql as $$
  select repeat(md5('code5710c-' || p_code), 2); $$;
select public.waiter_code_save('00000000-0000-4000-8000-000000025710', null, 'Ana', pg_temp.h('1111'), null, null);

-- A new guest with an opened ticket at the place.
create function pg_temp.bill(p_n integer) returns uuid language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '5710')::uuid;
  q text := repeat(md5('qr5710c-' || p_n), 2);
  o jsonb;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  perform public.pay_code_set(g, q);
  o := public.pay_bill_open(q, null, '00000000-0000-4000-8000-000000025710', 'mxn', false, repeat('d', 64));
  return (o->>'bill_id')::uuid;
end $$;

-- ── The calls, as text another session runs; the limit is three ──
create function pg_temp.try(p_bill uuid, p_code text) returns text language sql as $$
  select format('select public.waiter_code_check(%L, %L, %L, 3)', p_bill, '00000000-0000-4000-8000-000000025710', pg_temp.h(p_code)); $$;
-- Here, committed at once: the tries that came before the race.
create function pg_temp.now_do(p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute p_sql into r;
  return r;
end $$;
-- Two wrong tries, committed: the bill has one try left.
create function pg_temp.two_wrong(p_bill uuid) returns text language sql as $$
  select (pg_temp.now_do(pg_temp.try(p_bill, 'w1'))->>'tries_left') || ' '
      || (pg_temp.now_do(pg_temp.try(p_bill, 'w2'))->>'tries_left'); $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a5710', 'b5710'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a5710', 'b5710'] loop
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
  perform dblink_exec('a5710', 'begin');
  select r into a from dblink('a5710', p_first) as t(r jsonb);
  select pid into v_pid from dblink('b5710', 'select pg_backend_pid()') as t(pid integer);
  perform dblink_send_query('b5710', p_second);
  -- Waited = the second backend holds a lock that is not granted (15 s cap), not a fixed sleep.
  v_until := clock_timestamp() + interval '15 seconds';
  loop
    v_locked := exists (select 1 from pg_locks where pid = v_pid and not granted);
    exit when v_locked or clock_timestamp() > v_until;
    perform pg_sleep(0.02);
  end loop;
  v_busy := dblink_is_busy('b5710');
  perform dblink_exec('a5710', 'commit');
  select r into b from dblink_get_result('b5710') as t(r jsonb);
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
    perform dblink_send_query('b5710', p_other);
    perform dblink_send_query('a5710', p_one);
  else
    perform dblink_send_query('a5710', p_one);
    perform dblink_send_query('b5710', p_other);
  end if;
  select r into a from dblink_get_result('a5710') as t(r jsonb);
  select r into b from dblink_get_result('b5710') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;

-- How a bill stands: the name of its code (or none) | its wrong tries.
create function pg_temp.stands(p_bill uuid) returns text language sql as $$
  select coalesce((select w.name from public.place_waiter_codes w where w.id = b.waiter_code_id), 'none')
         || '|' || b.code_tries
    from public.pay_bills b where b.id = p_bill; $$;
-- What one call said: its outcome or refusal, and the tries left if it says.
create function pg_temp.one(p jsonb) returns text language sql as $$
  select concat_ws(' ', coalesce(p->>'outcome', p->>'code'), p->>'tries_left'); $$;
-- What a race said: first answer > second answer, and whether the second waited.
create function pg_temp.said(p jsonb) returns text language sql as $$
  select coalesce('error: ' || (p->>'error'),
    concat_ws(' ', pg_temp.one(p->'first'), '>', pg_temp.one(p->'second'),
              case when (p->>'waited')::boolean then 'waited' else 'did not wait' end)); $$;

create temp table s (n integer primary key, id uuid, r jsonb);
insert into s (n, id) select g, pg_temp.bill(g) from generate_series(1, 5) g;

-- ── Two wrong tries at once count as two ──
update s set r = pg_temp.race(pg_temp.try(id, 'x1'), pg_temp.try(id, 'x2')) where n = 1;
select is((select pg_temp.said(r) from s where n = 1), 'wrong_code 2 > wrong_code 1 waited',
  'a wrong try in flight: the second waits for it and is counted after it');
select is((select pg_temp.stands(id) from s where n = 1), 'none|2', 'two wrong tries at once are two');

-- ── One try left, two wrong tries at once: only one is the last ──
select is((select pg_temp.two_wrong(id) from s where n = 2), '2 1', 'two wrong tries before: one is left');
update s set r = pg_temp.race(pg_temp.try(id, 'x1'), pg_temp.try(id, 'x2')) where n = 2;
select is((select pg_temp.said(r) from s where n = 2), 'locked 0 > locked 0 waited',
  'the last try in flight locks the bill: the second waits and finds it locked');
select is((select pg_temp.stands(id) from s where n = 2), 'none|3', 'the count stops at the limit: the second was not a try');

-- ── The last wrong try and the right code at once ──
select is((select pg_temp.two_wrong(id) from s where n = 3), '2 1', 'two wrong tries before: one is left');
update s set r = pg_temp.race(pg_temp.try(id, 'x1'), pg_temp.try(id, '1111')) where n = 3;
select is((select pg_temp.said(r) from s where n = 3), 'locked 0 > locked 0 waited',
  'the last wrong try in flight: the right code waits and is refused, locked');
select is((select pg_temp.stands(id) from s where n = 3), 'none|3', 'a locked bill has no code');

update s set r = pg_temp.race(pg_temp.try(id, '1111'), pg_temp.try(id, 'x1')) where n = 4;
select is((select pg_temp.said(r) from s where n = 4), 'matched > already waited',
  'the right code in flight: a wrong one waits and finds the bill has its code');
select is((select pg_temp.stands(id) from s where n = 4), 'Ana|0', 'the code is kept and the late try is not counted');

update s set r = pg_temp.race(pg_temp.try(id, 'x1'), pg_temp.try(id, '1111')) where n = 5;
select is((select pg_temp.said(r) from s where n = 5), 'wrong_code 2 > matched waited',
  'a wrong try with tries left in flight: the right code waits, then matches');
select is((select pg_temp.stands(id) from s where n = 5), 'Ana|1', 'one wrong try, then the code');

-- ── The same pairs with nothing held open: both sent at the same moment ──
create temp table f (n integer primary key, id uuid, pair text, r jsonb);
insert into f (n, id, pair)
select g, pg_temp.bill(g), case when g <= 11 then 'wrong' when g <= 17 then 'last' else 'right' end
  from generate_series(6, 23) g;

update f set r = pg_temp.at_once(pg_temp.try(id, 'x1'), pg_temp.try(id, 'x2'), n % 2 = 0) where pair = 'wrong';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'wrong'), null,
  'two wrong tries at the same moment, six bills: no call fails');
select is((select array_agg(distinct pg_temp.stands(id)) from f where pair = 'wrong'), array['none|2'],
  'every bill counts both');

select is((select array_agg(distinct pg_temp.two_wrong(id)) from f where pair = 'last'), array['2 1'],
  'six bills with one try left');
update f set r = pg_temp.at_once(pg_temp.try(id, 'x1'), pg_temp.try(id, '1111'), n % 2 = 0) where pair = 'last';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'last'), null,
  'the last wrong try and the right code at the same moment: no call fails');
select is((select array_agg(pg_temp.stands(id)) from f
            where pair = 'last' and pg_temp.stands(id) not in ('none|3', 'Ana|2')),
  null, 'every bill is locked without a code, or has its code with the two tries it had: never both');

update f set r = pg_temp.at_once(pg_temp.try(id, '1111'), pg_temp.try(id, '1111'), n % 2 = 0) where pair = 'right';
select is((select string_agg(distinct r->>'error', ' · ') from f where pair = 'right'), null,
  'the right code twice at the same moment: no call fails');
select is(
  (select array_agg(distinct least(r->'one'->>'outcome', r->'other'->>'outcome') || ' '
                             || greatest(r->'one'->>'outcome', r->'other'->>'outcome')) from f where pair = 'right'),
  array['already matched'], 'one call stamps the code, the other finds it there');
select is((select array_agg(distinct pg_temp.stands(id)) from f where pair = 'right'), array['Ana|0'],
  'every bill has its code and no wrong try');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000025710')
  + (select count(*)::integer from public.place_waiter_codes where place_id = '00000000-0000-4000-8000-000000025710')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___5710')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___5710'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
