-- MESITA-4538 — Business Monitor lists. Nobody but the service role runs
-- them. Customers' owed amounts add up to the place's credit ledger (money):
-- each guest's row is the sum of their wallet_entries here, and the total is
-- the sum of every entry with a guest. Another place's credit never counts.
-- A customer filter returns only that guest's rows. The member id never
-- leaves: guests are per-place keys. An anonymous guest shows no photo.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a4538', 'maria.lopez@example.com'),
  ('00000000-0000-4000-8000-0000000b4538', null);
insert into public.consumers (id, full_name) values
  ('00000000-0000-4000-8000-0000000a4538', null),
  ('00000000-0000-4000-8000-0000000b4538', 'Ana Ruiz');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014538', 'mesita-4538-monitor', 'active', 'generating', 'MXN', 'Monitor Probe'),
  ('00000000-0000-4000-8000-000000024538', 'mesita-4538-other', 'active', 'generating', 'MXN', 'Other Monitor');
update public.place_google set google_name = 'Monitor Probe' where place_id = '00000000-0000-4000-8000-000000014538';
update public.place_google set google_name = 'Other Monitor' where place_id = '00000000-0000-4000-8000-000000024538';

-- Maria bought a MX$200 voucher (+MX$20 bonus) here; Ana bought one here and
-- one at the other place.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, paid_at, created_at)
values
  ('00000000-0000-4000-8000-000000114538', '00000000-0000-4000-8000-0000000a4538',
   '00000000-0000-4000-8000-000000014538', 20000, 'mxn', 'paid', 'acct_test_4538',
   'voucher_200', 2000, now() - interval '2 days', now() - interval '2 days'),
  ('00000000-0000-4000-8000-000000124538', '00000000-0000-4000-8000-0000000b4538',
   '00000000-0000-4000-8000-000000014538', 100000, 'mxn', 'paid', 'acct_test_4538',
   'voucher_1000', 20000, now() - interval '1 day', now() - interval '1 day'),
  ('00000000-0000-4000-8000-000000134538', '00000000-0000-4000-8000-0000000b4538',
   '00000000-0000-4000-8000-000000024538', 20000, 'mxn', 'paid', 'acct_test_4538',
   'voucher_200', 2000, now(), now());

insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
values
  ('00000000-0000-4000-8000-0000000a4538', '00000000-0000-4000-8000-000000014538', 'voucher', 20000, 'mxn',
   '00000000-0000-4000-8000-000000114538', false, now()),
  ('00000000-0000-4000-8000-0000000a4538', '00000000-0000-4000-8000-000000014538', 'bonus', 2000, 'mxn',
   '00000000-0000-4000-8000-000000114538', false, now()),
  ('00000000-0000-4000-8000-0000000b4538', '00000000-0000-4000-8000-000000014538', 'voucher', 100000, 'mxn',
   '00000000-0000-4000-8000-000000124538', false, now()),
  ('00000000-0000-4000-8000-0000000b4538', '00000000-0000-4000-8000-000000024538', 'voucher', 20000, 'mxn',
   '00000000-0000-4000-8000-000000134538', false, now());

select ok(
  not has_function_privilege('anon', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute')
  and has_function_privilege('service_role', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute'),
  'place_monitor_list is service-role only');
-- MESITA-7789: one signature, six arguments. A second overload would make the
-- door's six named arguments ambiguous, and every Activity list a 500.
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'place_monitor_list'),
  1, 'there is exactly one place_monitor_list');
select is(
  pg_get_function_identity_arguments('public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)'::regprocedure),
  'p_place_id uuid, p_livemode boolean, p_kind text, p_customer text, p_id uuid, p_before jsonb, p_rewards boolean',
  'and it takes the seven arguments the door sends');
select ok(
  not has_function_privilege('anon', 'public.place_customers(uuid,boolean,text,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_customers(uuid,boolean,text,jsonb)', 'execute'),
  'place_customers is service-role only');
select ok(
  not has_function_privilege('anon', 'public.place_views_page(uuid,text,integer,timestamptz,bigint,integer,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_views_page(uuid,text,integer,timestamptz,bigint,integer,text)', 'execute'),
  'place_views_page is service-role only');

select is(
  (public.place_customers('00000000-0000-4000-8000-000000014538', false) ->> 'count')::int, 2,
  'two guests have money rows here');
select is(
  (public.place_customers('00000000-0000-4000-8000-000000014538', false) ->> 'owed_cents')::bigint,
  (select sum(amount_cents)::bigint from public.wallet_entries
    where place_id = '00000000-0000-4000-8000-000000014538' and livemode = false and consumer_id is not null),
  'the total owed is the place''s ledger, nothing from the other place');
select is(
  (select sum((r ->> 'owed_cents')::bigint)::bigint from jsonb_array_elements(
     public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r),
  122000::bigint,
  'each guest''s owed adds up to the total');
select is(
  (public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows' -> 0 ->> 'owed_cents')::bigint,
  100000::bigint,
  'the guest owed the most comes first');
select ok(
  (public.place_customers('00000000-0000-4000-8000-000000014538', false)::text) !~ '0000000a4538',
  'the member id never leaves');

select is(
  (select count(*)::int from jsonb_array_elements(
     public.place_monitor_list('00000000-0000-4000-8000-000000014538', false, 'credits',
       public.place_customer_key('00000000-0000-4000-8000-000000014538', '00000000-0000-4000-8000-0000000a4538')) -> 'rows')),
  2,
  'a customer filter returns only that guest''s credit rows');
select is(
  jsonb_array_length(
    public.place_monitor_list('00000000-0000-4000-8000-000000014538', false, 'vouchers',
      null, '00000000-0000-4000-8000-000000114538') -> 'rows' -> 0 -> 'links'),
  2,
  'a voucher links to the credit rows it added');

-- MESITA-4682: two paid bills the waiter signed. Maria paid hers by card
-- (MX$150 + MX$10 tip, MX$50 refunded); Ana paid hers outside. MESITA-5456:
-- no bill is split and every bill is a guest's (origin left to its default).
-- MESITA-5452: a visit is a paid bill row.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                              held_at, paid_at)
values
  ('00000000-0000-4000-8000-000000224538', '00000000-0000-4000-8000-0000000a4538', '00000000-0000-4000-8000-000000014538',
   false, 'mxn', 'paid', 1, 15000, 1000, '{}'::jsonb, repeat('d', 64), now() - interval '3 hours', now() - interval '3 hours',
   'card', 0, 0, 16000, now() - interval '3 hours', now() - interval '3 hours'),
  ('00000000-0000-4000-8000-000000234538', '00000000-0000-4000-8000-0000000b4538', '00000000-0000-4000-8000-000000014538',
   false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb, repeat('d', 64), now() - interval '3 hours', now() - interval '3 hours',
   'cash', 0, 15000, 0, now() - interval '3 hours', now() - interval '3 hours');
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, card_cents, outside_cents, tip_cents, currency,
                                    status, stripe_account_id, paid_at, bill_id, refunded_cents)
values
  ('00000000-0000-4000-8000-000000314538', '00000000-0000-4000-8000-0000000a4538', '00000000-0000-4000-8000-000000014538',
   15000, 15000, 0, 1000, 'mxn', 'partly_refunded', 'acct_test_4538', now() - interval '3 hours',
   '00000000-0000-4000-8000-000000224538', 5000),
  ('00000000-0000-4000-8000-000000324538', '00000000-0000-4000-8000-0000000b4538', '00000000-0000-4000-8000-000000014538',
   15000, 0, 15000, 0, 'mxn', 'paid', null, now() - interval '3 hours',
   '00000000-0000-4000-8000-000000234538', 0);

select is(
  (select r ->> 'visits' from jsonb_array_elements(public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r
    where r ->> 'customer' = public.place_customer_key('00000000-0000-4000-8000-000000014538', '00000000-0000-4000-8000-0000000a4538')),
  '1',
  'a paid bill the waiter signed is one visit');
select is(
  (select (r ->> 'spent_cents')::bigint from jsonb_array_elements(public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r
    where r ->> 'customer' = public.place_customer_key('00000000-0000-4000-8000-000000014538', '00000000-0000-4000-8000-0000000a4538')),
  11000::bigint,
  'spent is her bill plus tip, less what was refunded');
select is(
  (select (r ->> 'spent_cents')::bigint from jsonb_array_elements(public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r
    where r ->> 'customer' = public.place_customer_key('00000000-0000-4000-8000-000000014538', '00000000-0000-4000-8000-0000000b4538')),
  15000::bigint,
  'Ana''s bill paid outside counts as spent');
select is(
  (select (r -> 'payload' ->> 'card_cents') || '/' || (r -> 'payload' ->> 'outside_cents')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000014538', false, 'visits') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000224538'),
  '15000/0',
  'Visits reads how a bill was settled from the bill row; the tip stands apart');
select is(
  (select (r -> 'payload' ->> 'split') || '/' || (r -> 'payload' ->> 'shares') || '/' || (r -> 'payload' ->> 'shares_total_cents')
          || '/' || coalesce(r -> 'payload' ->> 'share', 'none')
     from jsonb_array_elements(public.place_monitor_list('00000000-0000-4000-8000-000000014538', false, 'visits') -> 'rows') r
    where r ->> 'id' = '00000000-0000-4000-8000-000000224538'),
  'false/0/0/none',
  'MESITA-5456: no bill is split; the keys the Business app reads stay constant');
select is(
  (select array_agg(r ->> 'id') from jsonb_array_elements(
     public.place_monitor_list('00000000-0000-4000-8000-000000014538', false, 'payments') -> 'rows') r),
  array['00000000-0000-4000-8000-000000314538'],
  'Payments lists Stripe card charges only; a bill paid outside stays on Visits');

-- MESITA-4682: a save makes a customer before any visit. A quiet save does
-- not (it was promised to stay in the browser), nor a closed account.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000c4538'), ('00000000-0000-4000-8000-0000000d4538'), ('00000000-0000-4000-8000-0000000e4538');
-- Public members, each with a birth year: a Private one's like makes no
-- customer (MESITA-8185, place_views_private.test.sql).
insert into public.consumers (id, first_name, deleted_at, birth_year) values
  ('00000000-0000-4000-8000-0000000c4538', 'Saver', null, 1990),
  ('00000000-0000-4000-8000-0000000d4538', 'Quiet', null, 1990),
  ('00000000-0000-4000-8000-0000000e4538', 'Closed', now(), 1990);
insert into public.place_activity (consumer_id, place_id, kind, quiet) values
  ('00000000-0000-4000-8000-0000000c4538', '00000000-0000-4000-8000-000000014538', 'saved', false),
  ('00000000-0000-4000-8000-0000000d4538', '00000000-0000-4000-8000-000000014538', 'saved', true),
  ('00000000-0000-4000-8000-0000000e4538', '00000000-0000-4000-8000-000000014538', 'saved', false);
select is(
  (public.place_customers('00000000-0000-4000-8000-000000014538', false) ->> 'count')::int, 3,
  'a guest who saved the place is a customer; a quiet save or a closed account is not');
select is(
  (select r ->> 'saved' || '/' || (r ->> 'visits') || '/' || (r ->> 'owed_cents')
     from jsonb_array_elements(public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r
    where r ->> 'customer' = public.place_customer_key('00000000-0000-4000-8000-000000014538', '00000000-0000-4000-8000-0000000c4538')),
  'true/0/0',
  'the saver shows saved, no visits, no credit');
select is(
  (select count(*)::int from jsonb_array_elements(public.place_customers('00000000-0000-4000-8000-000000014538', false) -> 'rows') r
    where (r ->> 'saved')::boolean),
  1,
  'only the saver reads saved');

select * from finish();
rollback;
