-- MESITA-5690 (Genesis M1; A2) — Admin › Manage › Credit lines reads who
-- decided each line and when, and each live line's use.
--
-- What a failure here would cost: Pato approves a new line looking at figures
-- that are not the place's (a used amount that is not the chain's, lines that
-- do not add up to what the place owes), or a decision with the wrong name
-- on it.

begin;

create extension if not exists pgtap with schema public;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a5690', 'staff-5690@mesita.test'),
  ('00000000-0000-4000-8000-0000000c5690', 'owner-5690@mesita.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5690');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015690', 'mesita-5690-log', 'active', 'generating', 'MXN', 'Log Probe'),
  ('00000000-0000-4000-8000-000000025690', 'mesita-5690-first', 'active', 'generating', 'MXN', 'Log Probe First');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000015690', 'acct_test_5690', false, true);

-- A signed (ECB) request as business-credit-line-request writes it.
create or replace function pg_temp.request(p_place uuid, p_local bigint, p_signed_at timestamptz)
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
          'ecb', p_local, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', p_signed_at)
  returning id
$$;

create or replace function pg_temp.decide(p_line uuid, p_action text, p_note text default null,
                                          p_admin uuid default '00000000-0000-4000-8000-0000000a5690')
returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, p_admin, 'standard')
$$;

-- Money in flight counts as outstanding (wallet_place_outstanding).
create or replace function pg_temp.owe(p_place uuid, p_cents int)
returns void language sql as $$
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                       stripe_account_id, voucher, bonus_cents, application_fee_cents)
  values ('00000000-0000-4000-8000-0000000a5690', p_place, p_cents, 'mxn', 'opening', false,
          'acct_test_5690', 'voucher_1000', 0, 0)
$$;

-- One line as Admin reads it.
create or replace function pg_temp.line(p_id uuid)
returns jsonb language sql as $$
  select l from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l where l ->> 'id' = p_id::text
$$;

-- ━━━ Staff only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.admin_credit_lines(boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.admin_credit_lines(boolean)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.admin_credit_lines(boolean)', 'EXECUTE'),
  'the list, with its decision log, is service-role only');

-- ━━━ Who decided, and when ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- The oldest line: approved by an account that no longer exists.
create temp table l1 as
  select pg_temp.request('00000000-0000-4000-8000-000000015690', 1000000, now() - interval '3 days') as id;
select pg_temp.decide((select id from l1), 'approve', null, '00000000-0000-4000-8000-0000000d5690');
-- The second: approved by staff.
create temp table l2 as
  select pg_temp.request('00000000-0000-4000-8000-000000015690', 1800000, now() - interval '2 days') as id;
select pg_temp.decide((select id from l2), 'approve');
-- MESITA-6751: both are live once the owner accepts them.
select public.place_credit_line_accept(l.id, l.place_id, false, 18, current_date, 'ecb', l.local_cents, 'credit-2026-12-2',
                                       '00000000-0000-4000-8000-0000000a5690', null, null, null)
  from public.place_credit_lines l where l.id in ((select id from l1), (select id from l2));
-- A third request: rejected by staff, with the reason.
create temp table l3 as
  select pg_temp.request('00000000-0000-4000-8000-000000015690', 1800000, now() - interval '1 day') as id;
select pg_temp.decide((select id from l3), 'reject', 'Too soon');
-- A fourth: waiting.
create temp table l4 as
  select pg_temp.request('00000000-0000-4000-8000-000000015690', 1800000, now()) as id;

select is(
  pg_temp.line((select id from l2)) ->> 'decided_by_email', 'staff-5690@mesita.test',
  'an approved line names who approved it');
select is(
  (pg_temp.line((select id from l2)) ->> 'decided_at')::timestamptz,
  (select decided_at from public.place_credit_lines where id = (select id from l2)),
  'and when, as stored');
select is(
  array[pg_temp.line((select id from l3)) ->> 'decided_by_email', pg_temp.line((select id from l3)) ->> 'decision_note'],
  array['staff-5690@mesita.test', 'Too soon'],
  'a rejected line names who rejected it, with the reason');
select ok(
  pg_temp.line((select id from l1)) -> 'decided_by_email' = 'null'::jsonb
    and pg_temp.line((select id from l1)) ->> 'decided_at' is not null,
  'a line decided by an account that is gone shows what is stored: the time, no name');
select ok(
  pg_temp.line((select id from l4)) -> 'decided_by_email' = 'null'::jsonb
    and pg_temp.line((select id from l4)) -> 'decided_at' = 'null'::jsonb,
  'a pending request has no decision');

-- ━━━ Each live line's use is the chain's ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.owe('00000000-0000-4000-8000-000000015690', 1500000);

select is(
  (select jsonb_agg(jsonb_build_array(l ->> 'id', l -> 'used_cents', l -> 'remaining_cents') order by l ->> 'signed_at')
     from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
    where l ->> 'place_id' = '00000000-0000-4000-8000-000000015690' and l -> 'used_cents' <> 'null'::jsonb),
  (select jsonb_agg(jsonb_build_array(c.line_id::text, c.used_cents, c.remaining_cents) order by c.seq)
     from public.place_credit_line_chain('00000000-0000-4000-8000-000000015690', false) c),
  'the live lines carry the used and remaining amounts of place_credit_line_chain, line by line');
select is(
  array[(pg_temp.line((select id from l1)) ->> 'used_cents')::bigint, (pg_temp.line((select id from l1)) ->> 'remaining_cents')::bigint,
        (pg_temp.line((select id from l2)) ->> 'used_cents')::bigint, (pg_temp.line((select id from l2)) ->> 'remaining_cents')::bigint],
  array[1000000, 0, 500000, 1300000]::bigint[],
  'MX$15,000 owed on lines of MX$10,000 and MX$18,000: the older is full, the newer holds MX$5,000');
select is(
  (select sum((l ->> 'used_cents')::bigint)
     from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
    where l ->> 'place_id' = '00000000-0000-4000-8000-000000015690'),
  (pg_temp.line((select id from l4)) ->> 'outstanding_cents')::numeric,
  'the lines'' used amounts add up to the outstanding shown for the place');
select ok(
  pg_temp.line((select id from l3)) -> 'used_cents' = 'null'::jsonb
    and pg_temp.line((select id from l4)) -> 'used_cents' = 'null'::jsonb
    and pg_temp.line((select id from l4)) -> 'remaining_cents' = 'null'::jsonb,
  'a rejected and a pending line hold nothing: no used, no remaining');

-- ━━━ An ended line ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_credit_lines set ended_at = now(), end_note = 'Paid off',
       ended_by = (select id from auth.users where email = 'staff-5690@mesita.test')
 where id = (select id from l1);

select is(
  array[pg_temp.line((select id from l1)) ->> 'ended_by_email', pg_temp.line((select id from l1)) ->> 'end_note'],
  array['staff-5690@mesita.test', 'Paid off'],
  'an ended line names who ended it, with the note');
select ok(
  pg_temp.line((select id from l1)) -> 'used_cents' = 'null'::jsonb
    and (pg_temp.line((select id from l2)) ->> 'used_cents')::bigint = 1500000,
  'an ended line is out of the chain: what the place owes reads on the lines still live');

-- ━━━ A granted line, a withdrawn request ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table g1 as
  select (public.admin_grant_credit_line('00000000-0000-4000-8000-000000025690', false, 700000, 'Pilot',
                                         '00000000-0000-4000-8000-0000000a5690', 'staff-5690@mesita.test', 'standard') ->> 'line_id')::uuid as id;
create temp table g2 as
  select (public.admin_grant_credit_line('00000000-0000-4000-8000-000000025690', false, 300000, 'Pilot again',
                                         '00000000-0000-4000-8000-0000000d5690', 'gone-5690@mesita.test', 'standard') ->> 'line_id')::uuid as id;
select is(
  array[pg_temp.line((select id from g1)) ->> 'decided_by_email', pg_temp.line((select id from g1)) ->> 'decision_note'],
  array['staff-5690@mesita.test', 'Pilot'],
  'a granted line names who granted it, with the note');
select is(
  pg_temp.line((select id from g2)) ->> 'decided_by_email', 'gone-5690@mesita.test',
  'a granted line whose granter is gone keeps the email stored at the grant');

-- As business-credit-line-withdraw writes it: the place's own person.
update public.place_credit_lines
   set status = 'withdrawn', decided_at = now(), decided_by = '00000000-0000-4000-8000-0000000c5690'
 where id = (select id from l4);
select is(
  pg_temp.line((select id from l4)) ->> 'decided_by_email', 'owner-5690@mesita.test',
  'a withdrawn request names who withdrew it');

select * from finish();
rollback;
