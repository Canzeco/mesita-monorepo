-- MESITA-3168 — Premier Refill purchase: the check before a sale refuses
-- what premier_add_days would; a paid purchase is granted its days exactly
-- once; a refusal at settle adds nothing and stays paid for the refund;
-- nobody but the EFs touches the table or the two functions. MESITA-5677: the
-- check names the purchase (new, renew). Premier is the one plan, tier 1.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a3168');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a3168');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000316800', 'mesita-316800-probe', 'active', 'ready', 'USD', 'Pack Open'),
  ('00000000-0000-4000-8000-000000316801', 'mesita-316801-probe', 'archived', 'ready', 'USD', 'Pack Archived'),
  ('00000000-0000-4000-8000-000000316802', 'mesita-316802-probe', 'paused', 'ready', 'USD', 'Pack Disabled');
update public.place_google set google_name = 'Pack Open' where place_id = '00000000-0000-4000-8000-000000316800';
update public.place_google set google_name = 'Pack Archived' where place_id = '00000000-0000-4000-8000-000000316801';
update public.place_google set google_name = 'Pack Disabled' where place_id = '00000000-0000-4000-8000-000000316802';

insert into public.premier_refill_purchases (id, consumer_id, place_id, tier, days, amount_cents, stripe_checkout_session_id) values
  ('00000000-0000-4000-8000-0000000b3168', '00000000-0000-4000-8000-0000000a3168',
   '00000000-0000-4000-8000-000000316800', 1, 30, 15000, 'cs_test_3168_a'),
  ('00000000-0000-4000-8000-0000000c3168', '00000000-0000-4000-8000-0000000a3168',
   '00000000-0000-4000-8000-000000316801', 1, 30, 1500, 'cs_test_3168_b');

-- ━━━ EF-only ━━━
select ok(
  (select relrowsecurity from pg_class where oid = 'public.premier_refill_purchases'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'premier_refill_purchases')
    and not has_table_privilege('authenticated', 'public.premier_refill_purchases', 'SELECT')
    and not has_table_privilege('anon', 'public.premier_refill_purchases', 'SELECT')
    and not has_function_privilege('authenticated', 'public.premier_refill_check(uuid, smallint, integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.premier_refill_settle(uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_refill_settle(uuid, text)', 'EXECUTE'),
  'purchases are EF-only; the check and the settle are service-role only'
);

-- ━━━ The check before a sale ━━━
select is(premier_refill_check('00000000-0000-4000-8000-000000316800', 1::smallint, 30) ->> 'result', 'ok',
  'an active place with nothing running sells a pack');
select is(premier_refill_check('00000000-0000-4000-8000-000000316801', 1::smallint, 30) ->> 'code', 'archived',
  'an archived place is refused');
select is(premier_refill_check('00000000-0000-4000-8000-000000316802', 1::smallint, 30) ->> 'code', 'unlisted',
  'a Disabled place is refused unlisted');
select is(premier_refill_check('00000000-0000-4000-8000-000000316800', 1::smallint, 367) ->> 'code', 'days_invalid',
  'a pack over 366 days is refused (no paid plan refuses one since MESITA-5423)');
select is(premier_refill_check('00000000-0000-4000-8000-0000000fffff', 1::smallint, 30) ->> 'code', 'not_found',
  'an unknown place is refused not_found');

-- ━━━ Settle: granted once ━━━
select is(premier_refill_settle('00000000-0000-4000-8000-0000000b3168', 'pi_test_3168_a') ->> 'outcome', 'granted',
  'a paid purchase is granted');
select ok(
  (select status = 'granted' and paid_at is not null and stripe_payment_intent_id = 'pi_test_3168_a'
          and ends_at = now() + interval '30 days'
     from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000b3168'),
  'the purchase records the payment and the end'
);
select ok(
  (select count(*) = 1 and min(source) = 'purchase' and min(tier) = 1
     from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000316800' and request_id = 'purchase:00000000-0000-4000-8000-0000000b3168'),
  'one purchase row of Refill days, keyed by the purchase'
);
select is((select premier_tier from public.places where id = '00000000-0000-4000-8000-000000316800'), 1::smallint,
  'the place is Premier at once');
select is(premier_refill_settle('00000000-0000-4000-8000-0000000b3168', 'pi_test_3168_a') ->> 'replayed', 'true',
  'settling again answers granted, replayed');
select is((select count(*)::int from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000316800'), 1,
  'and adds nothing');

-- ━━━ Settle: refused stays paid for the refund ━━━
select is(premier_refill_settle('00000000-0000-4000-8000-0000000c3168', 'pi_test_3168_b') ->> 'code', 'archived',
  'a pack the place can no longer take is refused at settle');
select ok(
  (select status = 'paid' and refusal_code = 'archived' from public.premier_refill_purchases
    where id = '00000000-0000-4000-8000-0000000c3168')
    and not exists (select 1 from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000316801'),
  'it stays paid with its refusal and adds no days'
);

-- ━━━ The check names the purchase ━━━
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000316803', 'mesita-316803-probe', 'active', 'ready', 'USD', 'Pack Renewed');

select ok(
  (select r ->> 'result' = 'ok' and r ->> 'kind' = 'new' and (r ->> 'until')::timestamptz = now() + interval '365 days'
     from (select premier_refill_check('00000000-0000-4000-8000-000000316803', 1::smallint, 365) r) x),
  'no days: a new purchase');
select is(premier_refill_check('00000000-0000-4000-8000-000000316803', 2::smallint, 365) ->> 'code', 'tier_invalid',
  'any tier but 1 is refused');

select premier_add_days('00000000-0000-4000-8000-000000316803', 1::smallint, 300, 'purchase', null, 'p1');

select ok(
  (select r ->> 'result' = 'ok' and r ->> 'kind' = 'renew' and (r ->> 'until')::timestamptz = now() + interval '665 days'
     from (select premier_refill_check('00000000-0000-4000-8000-000000316803', 1::smallint, 365) r) x),
  '300 days left: a renewal that queues after them');

select premier_add_days('00000000-0000-4000-8000-000000316803', 1::smallint, 365, 'purchase', null, 'p2');

select is(premier_refill_check('00000000-0000-4000-8000-000000316803', 1::smallint, 365) ->> 'code', 'cap_reached',
  'with one renewal queued a second renewal is refused');

-- ━━━ kind and tier ━━━
select is((select kind from public.premier_refill_purchases where id = '00000000-0000-4000-8000-0000000b3168'), 'new',
  'a purchase with no kind reads new');
select throws_ok(
  $$insert into public.premier_refill_purchases (place_id, tier, days, amount_cents, kind)
    values ('00000000-0000-4000-8000-000000316803', 1, 30, 100, 'upgrade')$$,
  '23514', null,
  'kind is new or renew');
select throws_ok(
  $$insert into public.premier_refill_purchases (place_id, tier, days, amount_cents)
    values ('00000000-0000-4000-8000-000000316803', 2, 30, 100)$$,
  '23514', null,
  'a purchase is always of tier 1');

select * from finish();
rollback;
