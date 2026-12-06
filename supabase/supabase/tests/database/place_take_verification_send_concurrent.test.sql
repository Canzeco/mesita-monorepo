-- MESITA-6202 — a guest's 5-per-24h verification-send cap holds across
-- places. place_take_verification_send counted a guest's sends under the
-- PLACE's lock only, so one guest asking at two places at once could each
-- count 4 and each record a 5th and a 6th. It now takes the guest's lock
-- first (always before the place's). Two real sessions (dblink) send for one
-- guest, who has used 4 of 5, at two different places, sent at the same
-- moment, either one a hair ahead: exactly one goes through and the other is
-- refused guest_limit, and the guest ends with 5 sends, never 6.
--
-- Other sessions only see committed rows, so this file is NOT one rolled-back
-- transaction like its neighbours: it commits its fixtures and deletes them at
-- the end, and deletes any left by a run that died before starting. Every id
-- ends in 6202. Nothing here changes the schema or a function; dblink is
-- installed for the run and dropped after if it was not there.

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
    raise exception 'place_take_verification_send_concurrent.test.sql refuses to run: this server is not the local stack (ssl=%, server address %). It commits its fixtures, so it only runs with `supabase test db --local`.',
      current_setting('ssl'), coalesce(host(v_addr), 'unix socket');
  end if;
end
$guard$;

create extension if not exists pgtap with schema public;

-- ── Clean: before (a run that died) and after ──
create function pg_temp.clean() returns void language plpgsql as $$
begin
  delete from public.places where slug like 'mesita-6202-%';
  delete from public.consumers where id::text like '00000000-0000-4000-8000-00009___6202';
  delete from auth.users where id::text like '00000000-0000-4000-8000-00009___6202';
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
      perform dblink_connect('probe6202', c);
      perform dblink_disconnect('probe6202');
      insert into door values (c);
      return;
    exception when others then
      v_err := v_err || sqlerrm || ' · ';
    end;
  end loop;
  raise exception 'no second session can reach this database: %', v_err;
end $$;

select plan(4);

-- ── The fixtures, committed ──
-- Each guest asks at a pair of places of their own (a and b), so a place's
-- cap of 3 is never the limit under test.
create function pg_temp.place_a(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000' || (200 + p_n)::text || '6202')::uuid; $$;
create function pg_temp.place_b(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000' || (300 + p_n)::text || '6202')::uuid; $$;

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || (9000 + p_n)::text || '6202')::uuid; $$;
-- A guest who has used 4 of the 5 sends, at a place of their own so the
-- probe places' cap of 3 is not the limit under test.
create function pg_temp.spent(p_n integer) returns void language plpgsql as $$
declare
  g uuid := pg_temp.guest(p_n);
  o uuid := ('00000000-0000-4000-8000-00000' || (100 + p_n)::text || '6202')::uuid;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.places (id, slug, status, content_status, currency, name)
  values (o, 'mesita-6202-old-' || p_n, 'active', 'generating', 'MXN', 'Old ' || p_n);
  insert into public.places (id, slug, status, content_status, currency, name) values
    (pg_temp.place_a(p_n), 'mesita-6202-send-a' || p_n, 'active', 'generating', 'MXN', 'Send A ' || p_n),
    (pg_temp.place_b(p_n), 'mesita-6202-send-b' || p_n, 'active', 'generating', 'MXN', 'Send B ' || p_n);
  insert into public.place_verification_sends (place_id, consumer_id, channel, sent_at)
  select o, g, 'sms', now() - interval '1 hour' from generate_series(1, 4);
end $$;

create function pg_temp.hang_up() returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array['a6202', 'b6202'] loop
    if c = any (coalesce(dblink_get_connections(), '{}')) then perform dblink_disconnect(c); end if;
  end loop;
end $$;
create function pg_temp.dial() returns void language plpgsql as $$
declare c text;
begin
  perform pg_temp.hang_up();
  foreach c in array array['a6202', 'b6202'] loop
    perform dblink_connect(c, (select dsn from door));
    perform dblink_exec(c, 'set statement_timeout = ''30s''');
  end loop;
end $$;
-- Both sent at the same moment, the first or the second a hair ahead.
create function pg_temp.at_once(p_one text, p_other text, p_swap boolean) returns jsonb language plpgsql as $$
declare
  a jsonb;
  b jsonb;
begin
  perform pg_temp.dial();
  if p_swap then
    perform dblink_send_query('b6202', p_other);
    perform dblink_send_query('a6202', p_one);
  else
    perform dblink_send_query('a6202', p_one);
    perform dblink_send_query('b6202', p_other);
  end if;
  select r into a from dblink_get_result('a6202') as t(r jsonb);
  select r into b from dblink_get_result('b6202') as t(r jsonb);
  perform pg_temp.hang_up();
  return jsonb_build_object('one', a, 'other', b);
exception when others then
  perform pg_temp.hang_up();
  return jsonb_build_object('error', sqlerrm);
end $$;
create function pg_temp.send(p_n integer, p_place uuid) returns text language sql as $$
  select format('select public.place_take_verification_send(%L, %L, ''sms'')', p_place, pg_temp.guest(p_n)); $$;

-- ── Eight guests, each asking at both places at the same moment ──
create temp table f (n integer primary key, r jsonb);
insert into f (n) select g from generate_series(1, 8) g;
select pg_temp.spent(n) from f;

update f set r = pg_temp.at_once(
  pg_temp.send(n, pg_temp.place_a(n)),
  pg_temp.send(n, pg_temp.place_b(n)),
  n % 2 = 0);

select is((select string_agg(distinct r->>'error', ' · ') from f), null,
  'two sends at two places at the same moment, eight guests: no call fails');
select is((select array_agg(n) from f
            where (select array_agg(c order by c) from (values (r->'one'->>'code'), (r->'other'->>'code')) v(c))
                  is distinct from array['guest_limit', 'ok']),
  null, 'every guest got exactly one send through and one refused guest_limit, whichever was a hair ahead');
select is((select count(*)::integer from f
            where (select count(*) from public.place_verification_sends s where s.consumer_id = pg_temp.guest(f.n)) <> 5),
  0, 'every guest ends with 5 sends in the last 24 hours, never 6');

-- ── Leave nothing ──
select pg_temp.hang_up();
select pg_temp.clean();
select is(
  (select count(*)::integer from public.places where slug like 'mesita-6202-%')
  + (select count(*)::integer from auth.users where id::text like '00000000-0000-4000-8000-00009___6202')
  + (select count(*)::integer from public.consumers where id::text like '00000000-0000-4000-8000-00009___6202'),
  0, 'the committed fixtures are deleted');

select * from finish();

do $$ begin
  if not (select dblink from had) then drop extension dblink; end if;
end $$;
