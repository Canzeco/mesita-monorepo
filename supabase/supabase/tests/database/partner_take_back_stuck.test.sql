-- MESITA-5952 — a partner take-back Stripe keeps rejecting (money): the
-- nightly money check lists a take-back unsettled for more than 24 hours,
-- however often the sweep's retries write the row; a settled one, a fresh
-- one and a pending or void one are not listed. The row keeps when its
-- take-back opened: set once, kept through retries, cleared on settling.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000a015952'::uuid $$;
create function pg_temp.partner() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000b015952'::uuid $$;
create function pg_temp.id(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad(p_n::text, 2, '0') || '952')::uuid $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest()) on conflict do nothing;
insert into public.partners (id, consumer_id) values (pg_temp.partner(), pg_temp.guest());
insert into public.partner_codes (code, partner_id, expires_at) values ('STUK5952', pg_temp.partner(), now() + interval '12 months');

-- 1: transferred, 3000 taken back, 1000 reversed, open for 3 days (stuck).
-- 2: taken back and fully reversed long ago (settled).
-- 3: taken back an hour ago, nothing reversed yet (fresh).
-- 4: owed_back status, taken back, part owed, rest open for 2 days (stuck).
-- 5: pending with a take-back recorded (it reads void, never retried).
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, reversed_cents, owed_back_cents, updated_at, take_back_open_since)
values
  (pg_temp.id(1), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'mxn',
   'tr_5952_1', 'transferred', 3000, 1000, 0, now() - interval '3 days', now() - interval '3 days'),
  (pg_temp.id(2), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'mxn',
   'tr_5952_2', 'reversed', 3000, 3000, 0, now() - interval '20 days', null),
  (pg_temp.id(3), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'usd',
   'tr_5952_3', 'transferred', 3000, 0, 0, now() - interval '1 hour', now() - interval '1 hour'),
  (pg_temp.id(4), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'usd',
   'tr_5952_4', 'owed_back', 3000, 0, 500, now() - interval '2 days', now() - interval '2 days');
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status, taken_back_cents)
values
  (pg_temp.id(5), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'mxn', 'pending', 3000);

-- ━━━ The row keeps when its take-back opened ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select take_back_open_since is null from public.partner_commissions where id = pg_temp.id(5))
  and (select take_back_open_since is null from public.partner_commissions where id = pg_temp.id(2)),
  'a pending row and a settled row carry no open take-back'
);

-- The sweep's retry: Stripe rejects the reversal again, the row is written
-- with the same numbers and a fresh updated_at.
update public.partner_commissions
   set reversed_cents = 1000, owed_back_cents = 0, status = 'transferred', updated_at = now()
 where id = pg_temp.id(1);

select ok(
  (select take_back_open_since < now() - interval '2 days' from public.partner_commissions where id = pg_temp.id(1)),
  'a retry that settles nothing keeps when the take-back opened'
);

-- A row settled, then taken back further: it opens now.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, reversed_cents, updated_at)
values
  (pg_temp.id(6), pg_temp.partner(), 'STUK5952', 'premier', gen_random_uuid(), 10000, 3000, 'mxn',
   'tr_5952_6', 'transferred', 1000, 1000, now() - interval '10 days');
update public.partner_commissions set taken_back_cents = 3000 where id = pg_temp.id(6);

select ok(
  (select take_back_open_since >= now() - interval '1 minute' from public.partner_commissions where id = pg_temp.id(6)),
  'a settled row taken back further opens at that moment'
);

-- ━━━ The nightly money check ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table run_5952 as select * from public.wallet_reconcile_run();

select ok(
  (select run_ok from run_5952 where run_check = 'partner_take_back_stuck'),
  'the check runs'
);
select is(
  (select array_agg(subject_id order by subject_id) from public.wallet_reconcile_findings where check_key = 'partner_take_back_stuck'),
  array[pg_temp.id(1), pg_temp.id(4)],
  'only the take-backs unsettled for more than 24 hours are listed: not a settled one, a fresh one or a pending one'
);
select is(
  (select array[detail ->> 'partner_id', detail ->> 'code', detail ->> 'currency', detail ->> 'due_back_cents',
                detail ->> 'transfer', subject_kind, livemode::text]
     from public.wallet_reconcile_findings
    where check_key = 'partner_take_back_stuck' and subject_id = pg_temp.id(1)),
  array[pg_temp.partner()::text, 'STUK5952', 'mxn', '2000', 'tr_5952_1', 'partner_commission', 'false'],
  'the finding names the partner, the code, the currency and the cents still due back, in the commission''s mode'
);
select is(
  (select (detail ->> 'due_back_cents')::int from public.wallet_reconcile_findings
    where check_key = 'partner_take_back_stuck' and subject_id = pg_temp.id(4)),
  2500,
  'what is already owed back is not due back again'
);

-- ━━━ Settling ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.partner_commissions
   set reversed_cents = 3000, status = 'reversed', updated_at = now()
 where id = pg_temp.id(1);

select ok(
  (select take_back_open_since is null from public.partner_commissions where id = pg_temp.id(1)),
  'a settled take-back clears when it opened'
);

create temp table run_5952_b as select * from public.wallet_reconcile_run();

select is(
  (select run_found from run_5952_b where run_check = 'partner_take_back_stuck'),
  1,
  'the next run no longer finds the settled take-back'
);

select ok(
  not has_function_privilege('anon', 'internal.partner_commissions_take_back_open_since()', 'execute')
  and not has_function_privilege('authenticated', 'internal.partner_commissions_take_back_open_since()', 'execute'),
  'clients cannot run the trigger function'
);

select * from finish();
rollback;
