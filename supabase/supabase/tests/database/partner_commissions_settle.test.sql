-- MESITA-5935 — no commission is missed (money): the sweep's read of paid
-- purchases with a code and no commission filters before its limit, so rows
-- that need nothing never crowd out one that does; one Stripe mode at a
-- time; only service_role runs it. The money checks on what is owed are in
-- referral_payouts.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(5);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000a015935'::uuid $$;
create function pg_temp.partner() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000b015935'::uuid $$;
create function pg_temp.id(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad(p_n::text, 2, '0') || '935')::uuid $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest()) on conflict do nothing;
insert into public.partners (id, consumer_id) values (pg_temp.partner(), pg_temp.guest());
insert into public.partner_codes (code, partner_id, expires_at) values ('SETL5935', pg_temp.partner(), now() + interval '12 months');

-- ━━━ Purchases whose commission a settle path missed ━━━━━━━━━━━━━━━━━━━━━━━

-- A: newest, already has its commission. B: older, paid, none (missed).
-- C: expired, owes nothing. D: no code.
insert into public.place_creation_payments
  (id, consumer_id, google_place_id, amount_cents, list_amount_cents, discount_cents, partner_code, livemode, status, created_at)
values
  (pg_temp.id(1), pg_temp.guest(), 'g_5935_a', 90, 100, 10, 'SETL5935', false, 'paid', now() - interval '1 hour'),
  (pg_temp.id(2), pg_temp.guest(), 'g_5935_b', 90, 100, 10, 'SETL5935', false, 'paid', now() - interval '2 days'),
  (pg_temp.id(3), pg_temp.guest(), 'g_5935_c', 90, 100, 10, 'SETL5935', false, 'expired', now() - interval '3 hours');
insert into public.place_creation_payments (id, consumer_id, google_place_id, amount_cents, livemode, status, created_at)
values (pg_temp.id(4), pg_temp.guest(), 'g_5935_d', 100, false, 'paid', now());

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

-- ━━━ Only service_role ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute'),
  'clients cannot read missing commissions'
);
select ok(
  has_function_privilege('service_role', 'public.partner_commissions_missing(boolean, timestamptz, integer)', 'execute'),
  'service_role runs it'
);

select * from finish();
rollback;
