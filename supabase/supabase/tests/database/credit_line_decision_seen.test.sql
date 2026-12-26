-- MESITA-5737 (Genesis A1, point 33) — the owner is told once when Mesita
-- approves or rejects a credit line request: one read stamp per line,
-- decision_seen_at, the only column the place's own door moves on a decided
-- line.
--
-- What a failure here would cost: a notice that never goes away (the stamp
-- refused) or comes back (the stamp cleared), a notice for something that
-- was never decided, or a place's door that could rewrite a decision or the
-- signed terms the owner is told about.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5737');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015737', 'mesita-5737-seen', 'active', 'generating', 'MXN', 'Seen Probe');
-- Approve needs Stripe charging in the line's mode.
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000015737', 'acct_test_5737', false, true);

-- A signed request as business-credit-line-request writes it.
create or replace function pg_temp.request(p_signed_at timestamptz)
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values ('00000000-0000-4000-8000-000000015737', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
          'ecb', 1800000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', p_signed_at)
  returning id
$$;

create or replace function pg_temp.decide(p_line uuid, p_action text, p_note text default null)
returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, '00000000-0000-4000-8000-0000000a5737', 'standard')
$$;

-- What business-credit-line-seen writes (markDecisionsSeen).
create or replace function pg_temp.seen(p_line uuid)
returns int language sql as $$
  with u as (
    update public.place_credit_lines set decision_seen_at = now()
     where id = p_line and status in ('approved', 'rejected') and decision_seen_at is null
    returning 1)
  select count(*)::int from u
$$;

-- ━━━ The column ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select col_type_is('public', 'place_credit_lines', 'decision_seen_at', 'timestamp with time zone',
  'the read stamp is a time on the line');
select ok(
  not has_table_privilege('authenticated', 'public.place_credit_lines', 'UPDATE')
    and not has_table_privilege('anon', 'public.place_credit_lines', 'UPDATE'),
  'only the Edge Functions write it: no client role updates a line');

-- ━━━ A pending request is never "read" ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table lp as select pg_temp.request(now() - interval '3 days') as id;
select throws_ok(
  $$update public.place_credit_lines set decision_seen_at = now() where id = (select id from lp)$$,
  '23514', null, 'a pending request has no decision to read');
select is(pg_temp.seen((select id from lp)), 0, 'the door''s own write matches no pending line');

-- ━━━ An approval: unread until read, then read for good ━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.decide((select id from lp), 'approve') ->> 'ok', 'true', 'Mesita approves the request');
select is((select decision_seen_at from public.place_credit_lines where id = (select id from lp)), null,
  'a fresh decision is unread');
select is(pg_temp.seen((select id from lp)), 1, 'opening the page stamps it');
select isnt((select decision_seen_at from public.place_credit_lines where id = (select id from lp)), null,
  'and the stamp is stored, the same on every device');
select is(pg_temp.seen((select id from lp)), 0, 'a second open (another tab, another device) writes nothing');
select throws_ok(
  $$update public.place_credit_lines set decision_seen_at = null where id = (select id from lp)$$,
  '23514', null, 'a read decision never turns unread again');
select throws_ok(
  $$update public.place_credit_lines set decision_seen_at = now() + interval '1 day' where id = (select id from lp)$$,
  '23514', null, 'nor is its stamp moved');

-- ━━━ The stamp is the only thing the door may move ━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$update public.place_credit_lines set decision_note = 'Edited later' where id = (select id from lp)$$,
  '23514', null, 'a decision''s note never changes once made');
select throws_ok(
  $$update public.place_credit_lines set decided_at = now() - interval '1 year' where id = (select id from lp)$$,
  '23514', null, 'nor its time');
select throws_ok(
  $$update public.place_credit_lines set local_cents = 1 where id = (select id from lp)$$,
  '23514', null, 'the signed terms stay frozen');

-- ━━━ A rejection, and a request withdrawn ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table lr as select pg_temp.request(now() - interval '2 days') as id;
select is(pg_temp.decide((select id from lr), 'reject', 'Not enough sales yet') ->> 'ok', 'true',
  'Mesita rejects a request with a reason');
select is(pg_temp.seen((select id from lr)), 1, 'a rejection is read the same way');

create temp table lw as select pg_temp.request(now() - interval '1 day') as id;
update public.place_credit_lines set status = 'withdrawn', decided_at = now() where id = (select id from lw);
select throws_ok(
  $$update public.place_credit_lines set decision_seen_at = now() where id = (select id from lw)$$,
  '23514', null, 'a withdrawn request raises no notice and carries no stamp');

select * from finish();
rollback;
