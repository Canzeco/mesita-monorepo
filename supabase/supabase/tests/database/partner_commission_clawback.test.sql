-- MESITA-5786 — a commission taken back (money): what a partner owes comes
-- off their next commission once, oldest debt first, in the same mode and
-- currency only; the netting can be given back exactly; the numbers on a row
-- never contradict each other; only service_role runs the two functions.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000a015786'::uuid $$;
create function pg_temp.partner() returns uuid language sql as $$ select '00000000-0000-4000-8000-00000b015786'::uuid $$;
create function pg_temp.c(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad(p_n::text, 2, '0') || '786')::uuid $$;

insert into auth.users (id) values (pg_temp.guest());
insert into public.consumers (id) values (pg_temp.guest()) on conflict do nothing;
insert into public.partners (id, consumer_id) values (pg_temp.partner(), pg_temp.guest());
insert into public.partner_codes (code, partner_id, expires_at) values ('CLAW5786', pg_temp.partner(), now() + interval '12 months');

-- A debt: a transferred 26973 taken back in full, Stripe refused the reversal.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, owed_back_cents, created_at)
values
  (pg_temp.c(1), pg_temp.partner(), 'CLAW5786', 'premier', gen_random_uuid(), 89910, 26973, 'usd',
   'tr_5786_1', 'owed_back', 26973, 26973, now() - interval '3 days');

-- The partner's next commission: 30000, pending.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, created_at)
values
  (pg_temp.c(2), pg_temp.partner(), 'CLAW5786', 'premier', gen_random_uuid(), 100000, 30000, 'usd', now());

-- ━━━ Netting (money) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.partner_commission_net(pg_temp.c(2)), 26973, 'the next commission of 30000 nets the 26973 owed');
select is(
  (select array[recovered_cents::text, status] from public.partner_commissions where id = pg_temp.c(1)),
  array['26973', 'reversed'],
  'the debt reads recovered (reversed)'
);
select is(
  (select array[netted_cents, (netted_from ->> pg_temp.c(1)::text)::integer] from public.partner_commissions where id = pg_temp.c(2)),
  array[26973, 26973],
  'the commission records what it netted and from which debt'
);
select is(public.partner_commission_net(pg_temp.c(2)), 26973, 'a second call answers the first netting and takes nothing more');
select is((select recovered_cents from public.partner_commissions where id = pg_temp.c(1)), 26973, 'the debt is recovered once');

select is(public.partner_commission_unnet(pg_temp.c(2)), 26973, 'the netting is given back');
select is(
  (select array[recovered_cents::text, status] from public.partner_commissions where id = pg_temp.c(1)),
  array['0', 'owed_back'],
  'the debt is owed again in full'
);
select ok((select netted_cents is null and netted_from is null from public.partner_commissions where id = pg_temp.c(2)), 'the commission is un-netted');

-- Two debts, oldest first; one in another currency is never touched.
insert into public.partner_commissions
  (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency,
   stripe_transfer_id, status, taken_back_cents, owed_back_cents, created_at)
values
  (pg_temp.c(3), pg_temp.partner(), 'CLAW5786', 'premier', gen_random_uuid(), 20000, 5000, 'usd',
   'tr_5786_3', 'owed_back', 5000, 5000, now() - interval '5 days'),
  (pg_temp.c(4), pg_temp.partner(), 'CLAW5786', 'premier', gen_random_uuid(), 20000, 6000, 'mxn',
   'tr_5786_4', 'owed_back', 6000, 6000, now() - interval '6 days');

select is(public.partner_commission_net(pg_temp.c(2)), 30000, 'a debt larger than the commission takes all of it, never more');
select is(
  (select array_agg(recovered_cents order by created_at) from public.partner_commissions where id in (pg_temp.c(3), pg_temp.c(1))),
  array[5000, 25000],
  'the oldest debt is recovered first, the rest from the next'
);
select is((select recovered_cents from public.partner_commissions where id = pg_temp.c(4)), 0, 'a debt in another currency is not netted');
select is((select status from public.partner_commissions where id = pg_temp.c(1)), 'owed_back', 'a debt still part owed reads owed_back');

-- A commission a debt consumed whole reads transferred with no transfer.
select lives_ok(
  $$ update public.partner_commissions set status = 'transferred', transferred_at = now() where id = pg_temp.c(2) $$,
  'a commission netted whole reads transferred with no transfer'
);

-- ━━━ The numbers never contradict each other ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$ update public.partner_commissions set recovered_cents = owed_back_cents + 1 where id = pg_temp.c(3) $$,
  '23514', null, 'more recovered than was owed is refused'
);
select throws_ok(
  $$ update public.partner_commissions set taken_back_cents = commission_cents + 1 where id = pg_temp.c(3) $$,
  '23514', null, 'more taken back than the commission is refused'
);
select throws_ok(
  $$ update public.partner_commissions set stripe_transfer_id = null, status = 'transferred', taken_back_cents = 0, owed_back_cents = 0, recovered_cents = 0 where id = pg_temp.c(3) $$,
  '23514', null, 'a transferred commission with no transfer and no netting is refused'
);

-- ━━━ Access (auth) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.partner_commission_net(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_commission_net(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.partner_commission_unnet(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_commission_unnet(uuid)', 'execute'),
  'anon and authenticated cannot net or un-net a commission'
);

select * from finish();
rollback;
