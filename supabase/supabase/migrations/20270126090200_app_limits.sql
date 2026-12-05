-- MESITA-5708 (Genesis M3, point 24) — limits have one home.
--
-- Pato prefers limits to suspensions: a starting set of limits, each a number
-- he can edit, enforced in the backend, with a log of every time one is hit.
--
--   app_limits        one row per named limit: the number, the window, on/off.
--   app_limit_takes   one row per allowed take (key, subject, at): the count.
--   app_limit_hits    one row per refusal (key, subject, at): the log.
--   limit_take(key, subject)   counts the subject's takes inside the window
--                     and either records one more and allows, or records a hit
--                     and refuses with the time a slot frees.
--
-- The guards that exist today (place_take_code_try, place_create_ip_take,
-- business_search_take, place_take_verification_send, wallet_gift_link_guard,
-- reservation_insert_capped, sign_in_code_take_call) stay as they are. Nothing
-- calls limit_take in this migration: each limit's door is its own issue.
--
-- Additive and idempotent: three new tables, one new function, a seed that
-- never overwrites a number Pato already changed.

-- ━━━ The limits ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.app_limits (
  key            text primary key,
  max            integer not null,
  window_seconds integer not null,
  enabled        boolean not null default true,
  updated_at     timestamptz not null default now(),
  constraint app_limits_key_shape check (key ~ '^[a-z][a-z0-9_]{2,62}$'),
  constraint app_limits_max_positive check (max >= 1),
  -- 90 days is how long takes and hits are kept: a longer window would count
  -- rows the sweep already deleted.
  constraint app_limits_window_range check (window_seconds between 1 and 7776000)
);

alter table public.app_limits enable row level security;
revoke all on table public.app_limits from public, anon, authenticated;
grant all on table public.app_limits to service_role;

comment on table public.app_limits is
  'MESITA-5708 One row per named limit: max takes per subject inside window_seconds, and whether it is on. Read by limit_take; the numbers are Pato''s to edit. RLS on, no policy: Edge Functions only.';

drop trigger if exists app_limits_set_updated_at on public.app_limits;
create trigger app_limits_set_updated_at before update on public.app_limits
  for each row execute function internal.set_updated_at();

-- The limits are configuration: they survive admin_reset_database. The takes
-- and the hits are activity and are wiped with the rest.
insert into public.admin_reset_preserve (table_name, reason) values
  ('app_limits', 'MESITA-5708: the named limits and their numbers are configuration.')
on conflict (table_name) do nothing;

-- ━━━ The takes (the count) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The subject is an id or a hash, never a phone number or a name in clear:
-- lowercase hex with optional hyphens, 32 to 64 characters. A uuid and a
-- SHA-256 in hex both fit; a phone number, an email and a name do not.
create table if not exists public.app_limit_takes (
  id      bigint generated always as identity primary key,
  key     text not null,
  subject text not null,
  at      timestamptz not null default clock_timestamp(),
  constraint app_limit_takes_subject_shape check (subject ~ '^[0-9a-f-]{32,64}$')
);

create index if not exists app_limit_takes_subject_idx on public.app_limit_takes (key, subject, at);
create index if not exists app_limit_takes_at_idx on public.app_limit_takes (at);

alter table public.app_limit_takes enable row level security;
revoke all on table public.app_limit_takes from public, anon, authenticated;
grant all on table public.app_limit_takes to service_role;

comment on table public.app_limit_takes is
  'MESITA-5708 One row per take limit_take allowed: the count behind every limit. A subject''s rows older than the limit''s window are deleted by its next take, and any row older than 90 days by any take. RLS on, no policy: Edge Functions only.';

-- ━━━ The hits (the log) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.app_limit_hits (
  id      bigint generated always as identity primary key,
  key     text not null,
  subject text not null,
  at      timestamptz not null default clock_timestamp(),
  constraint app_limit_hits_subject_shape check (subject ~ '^[0-9a-f-]{32,64}$')
);

create index if not exists app_limit_hits_key_idx on public.app_limit_hits (key, at desc);
create index if not exists app_limit_hits_at_idx on public.app_limit_hits (at);

alter table public.app_limit_hits enable row level security;
revoke all on table public.app_limit_hits from public, anon, authenticated;
grant all on table public.app_limit_hits to service_role;

comment on table public.app_limit_hits is
  'MESITA-5708 One row per take limit_take refused: the log of every time a limit is hit. Rows older than 90 days are deleted by limit_take''s own sweep. RLS on, no policy: Edge Functions only.';

-- ━━━ The one function ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Answers jsonb {ok, code, ...} (the MESITA-5454 convention, read by
-- readOutcome):
--   {ok: true,  code: 'ok', used, max}         one more take recorded
--   {ok: false, code: 'limit', max, retry_at}  refused, one hit recorded;
--                                              retry_at is when a slot frees
--   {ok: true,  code: 'off'}                   the limit is disabled
--   {ok: true,  code: 'no_limit'}              no such key
-- 'off' and 'no_limit' write nothing.
--
-- Atomic per (key, subject): an advisory lock held to the end of the
-- transaction makes the second of two concurrent takes wait and then count
-- the first one's row, so the last slot goes to exactly one.
--
-- The sweep is the function's own: each take deletes the subject's rows that
-- left the window, and up to 500 takes and 500 hits older than 90 days (any
-- key, any subject; rows another take is deleting are skipped, so two sweeps
-- never wait on each other).
create or replace function public.limit_take(p_key text, p_subject text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_max integer;
  v_window interval;
  v_enabled boolean;
  v_now timestamptz;
  v_used integer;
  v_retry_at timestamptz;
begin
  if p_key is null or btrim(p_key) = '' then
    raise exception 'limit_take: key is required' using errcode = '22023';
  end if;
  if p_subject is null or p_subject !~ '^[0-9a-f-]{32,64}$' then
    raise exception 'limit_take: the subject must be an id or a hash in lowercase hex (32 to 64 characters), never a value in clear'
      using errcode = '22023';
  end if;

  select l.max, make_interval(secs => l.window_seconds), l.enabled
    into v_max, v_window, v_enabled
    from public.app_limits l
   where l.key = p_key;
  if not found then
    return jsonb_build_object('ok', true, 'code', 'no_limit');
  end if;
  if not v_enabled then
    return jsonb_build_object('ok', true, 'code', 'off');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('limit_take:' || p_key || ':' || p_subject, 0));
  -- Read the clock after the lock: a take that waited counts from now.
  v_now := clock_timestamp();

  delete from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject and t.at <= v_now - v_window;

  delete from public.app_limit_takes t
   where t.id in (select s.id from public.app_limit_takes s
                   where s.at < v_now - interval '90 days'
                   order by s.at limit 500 for update skip locked);
  delete from public.app_limit_hits h
   where h.id in (select s.id from public.app_limit_hits s
                   where s.at < v_now - interval '90 days'
                   order by s.at limit 500 for update skip locked);

  select count(*) into v_used
    from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject;

  if v_used < v_max then
    insert into public.app_limit_takes (key, subject, at) values (p_key, p_subject, v_now);
    return jsonb_build_object('ok', true, 'code', 'ok', 'used', v_used + 1, 'max', v_max);
  end if;

  insert into public.app_limit_hits (key, subject, at) values (p_key, p_subject, v_now);
  -- A slot frees when enough of the oldest takes leave the window to bring
  -- the count under max (more than one when the number was lowered).
  select t.at + v_window into v_retry_at
    from public.app_limit_takes t
   where t.key = p_key and t.subject = p_subject
   order by t.at, t.id
   offset (v_used - v_max) limit 1;
  return jsonb_build_object('ok', false, 'code', 'limit', 'max', v_max, 'retry_at', v_retry_at);
end;
$function$;

revoke all on function public.limit_take(text, text) from public;
revoke execute on function public.limit_take(text, text) from anon, authenticated;
grant execute on function public.limit_take(text, text) to service_role;

comment on function public.limit_take(text, text) is
  'MESITA-5708 The one take for every named limit in app_limits: allows and records a take, or refuses, records a hit in app_limit_hits and answers when a slot frees. A disabled limit and an unknown key allow and write nothing. service_role only.';

-- ━━━ The starting set ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Each generous enough that normal use is never refused. A day is 86,400 s,
-- an hour 3,600 s, a month 30 days; "per checkout" and "per session" count
-- over a day, longer than either lives. on conflict do nothing: a re-run
-- never puts back a number Pato changed.
insert into public.app_limits (key, max, window_seconds) values
  ('voucher_buys_per_guest_day',           10, 86400),
  ('pay_bill_checkouts_per_guest_hour',    10, 3600),
  ('waiter_code_wrong_tries_per_checkout',  5, 86400),
  ('sign_in_codes_per_phone_hour',          5, 3600),
  ('partner_code_checks_per_session',      10, 86400),
  ('places_added_per_account_day',          3, 86400),
  ('credit_requests_per_place_month',       3, 2592000)
on conflict (key) do nothing;
