-- MESITA-5752 — a partner code's discount on what a place pays Mesita. Both
-- purchase tables carry partner_code, list_amount_cents and discount_cents;
-- a row without a code reads null, null, 0 (old rows and old calls alike);
-- with a code the charge is the list less the discount, to the cent, and a
-- row that breaks that (a session at the list price stored as discounted)
-- is refused by the table. place_create_open stores the code with the row
-- and is still one function.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000c5752');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000c5752');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000575200', 'mesita-575200-probe', 'active', 'ready', 'USD', 'Code Probe');

-- ━━━ The columns ━━━
select has_column('public', 'place_creation_payments', 'partner_code', 'place_creation_payments.partner_code exists');
select has_column('public', 'premier_refill_purchases', 'partner_code', 'premier_refill_purchases.partner_code exists');

-- ━━━ No code: exactly as before ━━━
select is(
  (select array[r -> 'row' ->> 'partner_code', r -> 'row' ->> 'list_amount_cents', r -> 'row' ->> 'discount_cents',
                r -> 'row' ->> 'amount_cents']
     from place_create_open('00000000-0000-4000-8000-0000000c5752', 'c_old', 'Old', 100, false) r),
  array[null, null, '0', '100'],
  'the old call opens a row with no code, no list and no discount'
);
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'place_create_open'),
  1,
  'place_create_open is one function, no overload'
);

-- ━━━ A code: list 10900, 10% off half up = 1090, charge 9810 ━━━
select is(
  (select array[(r -> 'row' ->> 'amount_cents')::int, (r -> 'row' ->> 'list_amount_cents')::int,
                (r -> 'row' ->> 'discount_cents')::int, (r -> 'row' ->> 'place_amount_cents')::int,
                (r -> 'row' ->> 'plan_amount_cents')::int]
     from place_create_open(
       p_consumer_id := '00000000-0000-4000-8000-0000000c5752', p_google_place_id := 'c_pro', p_name := 'Pro',
       p_amount_cents := 9810, p_livemode := false, p_max_open := 3,
       p_plan_tier := 1::smallint, p_place_amount_cents := 900, p_plan_amount_cents := 8910,
       p_partner_code := 'MESA2026', p_list_amount_cents := 10900, p_discount_cents := 1090) r),
  array[9810, 10900, 1090, 900, 8910],
  'a start with a code stores the charge, the list, the discount and the discounted parts'
);
select is(
  (select partner_code from public.place_creation_payments where google_place_id = 'c_pro'),
  'MESA2026',
  'the row keeps the code'
);

-- ━━━ The money rule ━━━
select throws_ok(
  $$select place_create_open(
      p_consumer_id := '00000000-0000-4000-8000-0000000c5752', p_google_place_id := 'c_list', p_name := null,
      p_amount_cents := 10900, p_livemode := false, p_max_open := 3,
      p_plan_tier := 1::smallint, p_place_amount_cents := 1000, p_plan_amount_cents := 9900,
      p_partner_code := 'MESA2026', p_list_amount_cents := 10900, p_discount_cents := 1090)$$,
  '23514',
  null,
  'a code row charging the list price while it stores a discount is refused'
);
select throws_ok(
  $$insert into public.place_creation_payments
      (consumer_id, google_place_id, amount_cents, livemode, status, discount_cents)
    values ('00000000-0000-4000-8000-0000000c5752', 'c_nocode', 90, false, 'expired', 10)$$,
  '23514',
  null,
  'a discount without a code is refused'
);
select throws_ok(
  $$insert into public.place_creation_payments
      (consumer_id, google_place_id, amount_cents, livemode, status, partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-0000000c5752', 'c_shape', 90, false, 'expired', 'mesa 2026', 100, 10)$$,
  '23514',
  null,
  'a code outside the stored shape is refused'
);
select lives_ok(
  $$insert into public.place_creation_payments
      (consumer_id, google_place_id, amount_cents, livemode, status, plan_tier, place_amount_cents, plan_amount_cents,
       partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-0000000c5752', 'c_cheap', 8955, false, 'expired', 1, 45, 8910,
            'MESA2026', 9950, 995)$$,
  'a discounted place part under 50 cents inside a plan payment is stored'
);

-- ━━━ premier_refill_purchases ━━━
select lives_ok(
  $$insert into public.premier_refill_purchases
      (consumer_id, place_id, tier, days, amount_cents, partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-0000000c5752', '00000000-0000-4000-8000-000000575200', 2, 365,
            89910, 'MESA2026', 99900, 9990)$$,
  'a Max year with a code stores 89910 charged, 99900 listed, 9990 off'
);
select throws_ok(
  $$insert into public.premier_refill_purchases
      (consumer_id, place_id, tier, days, amount_cents, partner_code, list_amount_cents, discount_cents)
    values ('00000000-0000-4000-8000-0000000c5752', '00000000-0000-4000-8000-000000575200', 1, 365,
            9900, 'MESA2026', 9900, 990)$$,
  '23514',
  null,
  'a refill row charging the list price while it stores a discount is refused'
);
insert into public.premier_refill_purchases (id, consumer_id, place_id, tier, days, amount_cents)
  values ('00000000-0000-4000-8000-0000000d5752', '00000000-0000-4000-8000-0000000c5752',
          '00000000-0000-4000-8000-000000575200', 1, 365, 9900);
select is(
  (select array[coalesce(partner_code, 'null'), coalesce(list_amount_cents::text, 'null'), discount_cents::text]
     from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000d5752'),
  array['null', 'null', '0'],
  'a refill row without a code reads no code, no list, discount 0'
);

select * from finish();
rollback;
