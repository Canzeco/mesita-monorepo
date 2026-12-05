-- MESITA-5935 — partner commissions settle completely (money): the sweeps'
-- reads filter before their limit, so rows that need nothing never crowd out
-- one that does; the nightly money check names a partner debt no later
-- commission in its currency can recover, and a pending commission of a
-- partner who left; only service_role runs the two reads.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000a015935'::uuid $$;
create function pg_temp.partner() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000b015935'::uuid $$;
create function pg_temp.id(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad(p_n::text, 2, '0') || '935')::uuid $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest()) on conflict do nothing;
insert into public.partners (id, consumer_id) values (pg_temp.partner(), pg_temp.guest());
insert into public.partner_codes (code, partner_id, expires_at) values ('SETL5935', pg_temp.partner(), now() + interval '12 months');

-- ━━━ Purchases whose commission a settle path missed ━━━━━━━━━━━━━━━━━━━━━━━

-- A: newest, already has its commission. B: older, created, none (missed).
-- C: expired, owes nothing. D: no code.
insert into public.place_creation_payments
  (id, consumer_id, google_place_id, amount_cents, list_amount_cents, discount_cents, partner_code, livemode, status, created_at)
values
  (pg_temp.id(1), pg_temp.guest(), 'g_5935_a', 90, 100, 10, 'SETL5935', false, 'created', now() - interval '1 hour'),
  (pg_temp.id(2), pg_temp.guest(), 'g_5935_b', 90, 100, 10, 'SETL5935', false, 'created', now() - interval '2 days'),
  (pg_temp.id(3), pg_temp.guest(), 'g_5935_c', 90, 100, 10, 'SETL5935', false, 'expired', now() - interval '3 hours');
insert into public.place_creation_payments (id, consumer_id, google_place_id, amount_cents, livemode, status, created_at)
values (pg_temp.id(4), pg_temp.guest(), 'g_5935_d', 100, false, 'created', now());

insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status)
values
  (pg_temp.id(11), pg_temp.partner(), 'SETL5935', 'place_create', pg_temp.id(1), 90, 27, 'usd', 'pending');

select is(
  (select array_agg(id) from public.partner_commissions_missing(false, now() - interval '30 days', 1)),
  array[pg_temp.id(2)],
  'with a limit of one, the older purchase with no commission is found past the newer one that has its own'
);
select is(
  (select count(*)::int from public.partner_commissions_missing(false, now() - interval '30 days', 100)),
  1,
  'an expired purchase, one without a code and one already recorded are not missing'
);
select is(
  (select count(*)::int from public.partner_commissions_missing(true, now() - interval '30 days', 100)),
  0,
  'the other Stripe mode reads none'
);

-- ━━━ Take-backs not settled yet ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 12: part taken back and reversed long ago (settled). 13: taken back,
-- nothing reversed yet (open). 14: void.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, reversed_cents, updated_at)
values
  (pg_temp.id(12), pg_temp.partner(), 'SETL5935', 'premier', gen_random_uuid(), 10000, 3000, 'usd',
   'tr_5935_12', 'transferred', 1000, 1000, now() - interval '20 days'),
  (pg_temp.id(13), pg_temp.partner(), 'SETL5935', 'premier', gen_random_uuid(), 10000, 3000, 'usd',
   'tr_5935_13', 'transferred', 3000, 0, now());
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status)
values
  (pg_temp.id(14), pg_temp.partner(), 'SETL5935', 'premier', gen_random_uuid(), 10000, 3000, 'usd', 'void');

select is(
  (select array_agg(id) from public.partner_commission_take_backs_open(false, 1)),
  array[pg_temp.id(13)],
  'with a limit of one, the open take-back is read past an older settled one'
);

-- ━━━ The nightly money check ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 15: a USD debt (Stripe refused the reversal). 16: the partner's next
-- commission, in MXN: the debt is never netted against it.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, owed_back_cents, created_at)
values
  (pg_temp.id(15), pg_temp.partner(), 'SETL5935', 'premier', gen_random_uuid(), 10000, 3000, 'usd',
   'tr_5935_15', 'owed_back', 3000, 3000, now() - interval '5 days');
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status, created_at)
values
  (pg_temp.id(16), pg_temp.partner(), 'SETL5935', 'premier', gen_random_uuid(), 100000, 30000, 'mxn', 'pending', now());

create temp table run_5935 as select * from public.wallet_reconcile_run();

select ok(
  (select bool_and(run_ok) from run_5935 where run_check in ('partner_debt_other_currency', 'partner_commission_held')),
  'both partner checks run'
);
select is(
  (select array[detail ->> 'currency', detail ->> 'owed_cents', detail -> 'other_currencies' ->> 0, livemode::text]
     from public.wallet_reconcile_findings
    where check_key = 'partner_debt_other_currency' and subject_kind = 'partner_commission' and subject_id = pg_temp.id(15)),
  array['usd', '3000', 'mxn', 'false'],
  'a USD debt with only a later MXN commission is a finding, in the commission''s mode'
);
select is(
  (select count(*)::int from public.wallet_reconcile_findings where check_key = 'partner_commission_held'),
  0,
  'a partner still in the program has no held commission'
);

update public.partners set deactivated_at = now() where id = pg_temp.partner();
create temp table run_5935_b as select * from public.wallet_reconcile_run();

select is(
  (select array_agg(subject_id order by subject_id) from public.wallet_reconcile_findings where check_key = 'partner_commission_held'),
  array[pg_temp.id(11), pg_temp.id(16)],
  'every pending commission of a partner who left is a finding'
);

-- ━━━ Only service_role ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute'),
  'clients cannot read missing commissions'
);
select ok(
  not has_function_privilege('anon', 'public.partner_commission_take_backs_open(boolean, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_commission_take_backs_open(boolean, integer)', 'execute'),
  'clients cannot read open take-backs'
);
select ok(
  has_function_privilege('service_role', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute')
  and has_function_privilege('service_role', 'public.partner_commission_take_backs_open(boolean, integer)', 'execute'),
  'service_role runs both'
);

select * from finish();
rollback;
