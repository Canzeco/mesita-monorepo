-- MESITA-5708 — limits have one home: app_limits holds the numbers,
-- limit_take counts and refuses, app_limit_hits logs every refusal.
-- The race for the last slot is app_limits_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(27);

-- A limit of this test's own: 2 takes an hour. Subjects are ids.
insert into public.app_limits (key, max, window_seconds) values ('test_limit_5708', 2, 3600);

create function pg_temp.take(p_subject text) returns jsonb language sql as $$
  select public.limit_take('test_limit_5708', p_subject);
$$;
create function pg_temp.takes(p_subject text) returns integer language sql as $$
  select count(*)::integer from public.app_limit_takes where key = 'test_limit_5708' and subject = p_subject;
$$;
create function pg_temp.hits(p_subject text) returns integer language sql as $$
  select count(*)::integer from public.app_limit_hits where key = 'test_limit_5708' and subject = p_subject;
$$;

-- ━━━ Edge Functions only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
    where c.oid in ('public.app_limits'::regclass, 'public.app_limit_takes'::regclass, 'public.app_limit_hits'::regclass)),
  'the three limit tables have RLS on'
);
select is_empty(
  $$select tablename, policyname from pg_policies
     where schemaname = 'public' and tablename in ('app_limits', 'app_limit_takes', 'app_limit_hits')$$,
  'and no policy: a policy would open them to a client'
);
select is_empty(
  $$select r, t, p
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['public.app_limits', 'public.app_limit_takes', 'public.app_limit_hits']) t,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
     where has_table_privilege(r, t, p)$$,
  'anon and authenticated can neither read nor write the limit tables'
);
select ok(
  not has_function_privilege('anon', 'public.limit_take(text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.limit_take(text, text)', 'EXECUTE')
    and not has_function_privilege('public', 'public.limit_take(text, text)', 'EXECUTE'),
  'anon and authenticated cannot call limit_take'
);
select ok(
  has_function_privilege('service_role', 'public.limit_take(text, text)', 'EXECUTE')
    and (select p.prosecdef from pg_proc p where p.oid = 'public.limit_take(text, text)'::regprocedure),
  'limit_take is security definer and service_role calls it'
);

-- ━━━ Up to the limit, then refused with one hit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  array[
    pg_temp.take('00000000-0000-4000-8000-000000015708') ->> 'code',
    pg_temp.take('00000000-0000-4000-8000-000000015708') ->> 'code'
  ],
  array['ok', 'ok'],
  'takes up to the limit are allowed'
);
select is(pg_temp.takes('00000000-0000-4000-8000-000000015708'), 2, 'and each one is recorded');

create temp table refused as select pg_temp.take('00000000-0000-4000-8000-000000015708') as r;

select is(
  (select array[r ->> 'ok', r ->> 'code', r ->> 'max'] from refused),
  array['false', 'limit', '2'],
  'at the limit, the next take is refused'
);
select is(pg_temp.hits('00000000-0000-4000-8000-000000015708'), 1, 'and one hit row is written');
select is(pg_temp.takes('00000000-0000-4000-8000-000000015708'), 2, 'a refused take is not counted as a take');
select is(
  (select (r ->> 'retry_at')::timestamptz from refused),
  (select min(at) + interval '1 hour' from public.app_limit_takes
    where key = 'test_limit_5708' and subject = '00000000-0000-4000-8000-000000015708'),
  'the refusal says when a slot frees: when the oldest take leaves the window'
);
select is(
  pg_temp.take('00000000-0000-4000-8000-000000025708') ->> 'code', 'ok',
  'another subject has its own count'
);

-- ━━━ The number was lowered under a full window ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.app_limits set max = 1 where key = 'test_limit_5708';
select is(
  (pg_temp.take('00000000-0000-4000-8000-000000015708') ->> 'retry_at')::timestamptz,
  (select max(at) + interval '1 hour' from public.app_limit_takes
    where key = 'test_limit_5708' and subject = '00000000-0000-4000-8000-000000015708'),
  'with two takes held and the number lowered to one, a slot frees only when both older takes have left'
);
update public.app_limits set max = 2 where key = 'test_limit_5708';

-- ━━━ After the window ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.app_limit_takes set at = at - interval '61 minutes'
 where key = 'test_limit_5708' and subject = '00000000-0000-4000-8000-000000015708';

select is(
  pg_temp.take('00000000-0000-4000-8000-000000015708') ->> 'code', 'ok',
  'after the window passes, a take is allowed again'
);
select is(
  pg_temp.takes('00000000-0000-4000-8000-000000015708'), 1,
  'and the takes that left the window are deleted by that take'
);

-- ━━━ Off, and unknown ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.app_limits set enabled = false where key = 'test_limit_5708';
select is(
  array[
    pg_temp.take('00000000-0000-4000-8000-000000035708') ->> 'ok',
    pg_temp.take('00000000-0000-4000-8000-000000035708') ->> 'ok',
    pg_temp.take('00000000-0000-4000-8000-000000035708') ->> 'code'
  ],
  array['true', 'true', 'off'],
  'a disabled limit allows every take'
);
select is(
  pg_temp.takes('00000000-0000-4000-8000-000000035708') + pg_temp.hits('00000000-0000-4000-8000-000000035708'), 0,
  'and writes neither a take nor a hit'
);
update public.app_limits set enabled = true where key = 'test_limit_5708';

select is(
  public.limit_take('no_such_limit_5708', '00000000-0000-4000-8000-000000035708'),
  jsonb_build_object('ok', true, 'code', 'no_limit'),
  'an unknown key allows'
);
select is(
  (select count(*)::integer from public.app_limit_takes where key = 'no_such_limit_5708')
    + (select count(*)::integer from public.app_limit_hits where key = 'no_such_limit_5708'),
  0, 'and writes nothing'
);

-- ━━━ The subject is an id or a hash ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$select public.limit_take('test_limit_5708', '+5215512345678')$$, '22023', null,
  'a phone number in clear is not a subject'
);
select throws_ok(
  $$select public.limit_take('test_limit_5708', 'Ana Martinez Lopez de la Torre y Garcia')$$, '22023', null,
  'nor is a name'
);
select lives_ok(
  $$select public.limit_take('test_limit_5708', encode(sha256('+5215512345678'::bytea), 'hex'))$$,
  'a SHA-256 in hex is'
);
select throws_ok(
  $$insert into public.app_limit_hits (key, subject) values ('test_limit_5708', '+5215512345678')$$, '23514', null,
  'the log itself refuses a value in clear'
);

-- ━━━ The 90-day sweep is the function's own ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.app_limit_takes (key, subject, at)
  values ('old_key_5708', '00000000-0000-4000-8000-000000045708', now() - interval '91 days');
insert into public.app_limit_hits (key, subject, at)
  values ('old_key_5708', '00000000-0000-4000-8000-000000045708', now() - interval '91 days'),
         ('old_key_5708', '00000000-0000-4000-8000-000000045708', now() - interval '89 days');
do $$ begin perform pg_temp.take('00000000-0000-4000-8000-000000025708'); end; $$;
select is(
  array[
    (select count(*)::integer from public.app_limit_takes where key = 'old_key_5708'),
    (select count(*)::integer from public.app_limit_hits where key = 'old_key_5708')
  ],
  array[0, 1],
  'any take deletes takes and hits older than 90 days, of any key, and keeps younger ones'
);

-- ━━━ The table: the starting set, its bounds, and Reset ━━━━━━━━━━━━━━━━━━━━━

select results_eq(
  $$select key, max, window_seconds, enabled from public.app_limits where key <> 'test_limit_5708' order by key$$,
  $$values
    ('anonymous_views_per_address_place_hour'::text, 60,   3600, true),
    ('ask_turns_per_member_day'::text,             60,   86400, true),
    ('ask_turns_per_visitor_day',                  15,   86400, true),
    ('ask_turns_visitors_day',                    500,   86400, true),
    ('contact_messages_per_caller_hour',            5,    3600, true),
    ('credit_requests_per_place_month'::text,       3, 2592000, true),
    ('free_test_adds_per_day',                     20,   86400, true),
    ('google_suggests_per_caller_hour',           600,    3600, true),
    ('impression_batches_per_caller_hour',        400,    3600, true),
    ('inbound_calls_per_caller_day',                5,   86400, true),
    ('partner_code_checks_per_session',            10,   86400, true),
    ('pay_bill_checkouts_per_guest_hour',          10,    3600, true),
    ('place_notices_per_place_week',                1,  604800, true),
    ('premier_ad_records_per_caller_day',         400,   86400, true),
    ('quick_checkout_starts_per_address_hour',     10,    3600, true),
    ('reservations_per_guest_month',               10, 2592000, true),
    ('reverse_geocodes_per_caller_hour',          300,    3600, true),
    ('reward_gives_per_card_hour',                 30,    3600, true),
    ('reward_scans_per_card_hour',                 30,    3600, true),
    ('share_opens_per_caller_hour',              120,    3600, true),
    ('sign_in_codes_per_day',                    2000,   86400, true),
    ('sign_in_codes_per_phone_hour',                5,    3600, true),
    ('voucher_buys_per_guest_day',                 10,   86400, true),
    ('voucher_link_claims_per_account_day',        10,   86400, true)$$,
  'the starting set is seeded, each limit on'
);
select throws_ok(
  $$update public.app_limits set window_seconds = 7776001 where key = 'test_limit_5708'$$, '23514', null,
  'a window longer than the 90 days takes are kept is refused'
);
select ok(
  exists (select 1 from public.admin_reset_preserve where table_name = 'app_limits'),
  'the limits survive admin_reset_database: they are configuration'
);

select * from finish();
rollback;
