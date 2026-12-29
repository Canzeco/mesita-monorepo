-- MESITA-8062 — a guest's own places, the one rule Mesita's Wallet shows places by.
-- Pins who it protects: a guest never loses sight of money (every reason lists
-- its place), never sees a place that is not theirs, and removing a card is
-- refused, writing nothing, for each reason but a pin and an unfilled card.
-- One place per reason. Rolls back.

begin;
create extension if not exists pgtap with schema public;
select plan(29);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.guest() returns uuid language sql immutable as $$ select pg_temp.id('a8062'); $$;
create function pg_temp.other() returns uuid language sql immutable as $$ select pg_temp.id('b8062'); $$;
create function pg_temp.place(p_n integer) returns uuid language sql immutable as $$ select pg_temp.id(p_n || 'f8062'); $$;
create function pg_temp.reasons(p_n integer, p_guest uuid default pg_temp.guest()) returns text language sql as $$
  select coalesce((select array_to_string(reasons, ' ') from public.guest_own_places(p_guest, false, pg_temp.place(p_n))), 'none'); $$;
create function pg_temp.remove(p_n integer) returns text language sql as $$
  select coalesce(r ->> 'code', 'removed') from public.guest_own_place_remove(pg_temp.guest(), pg_temp.place(p_n), false) r; $$;

insert into auth.users (id) values (pg_temp.guest()), (pg_temp.other());
insert into public.consumers (id, first_name) values (pg_temp.guest(), 'Ana'), (pg_temp.other(), 'Beto');
insert into public.places (id, slug, status, content_status, currency, name)
  select pg_temp.place(n), 'mesita-8062-' || n, 'active', 'generating', 'MXN', 'Own Place ' || n from generate_series(1, 13) n;
insert into public.commerce_accounts (place_id, number, opened_at)
  select pg_temp.place(n), 1, now() - interval '40 days' from generate_series(1, 13) n;

select ok(
  not exists (
    select 1 from unnest(array['public.guest_own_places(uuid, boolean, uuid)', 'public.guest_own_place_kept(text[])',
                               'public.guest_own_place_remove(uuid, uuid, boolean)']) f,
                  unnest(array['anon', 'authenticated']) r
    where has_function_privilege(r, f, 'EXECUTE'))
    and has_function_privilege('service_role', 'public.guest_own_place_remove(uuid, uuid, boolean)', 'EXECUTE'),
  'only the service role reads or changes a guest''s own places');

-- ── One place per reason ───────────────────────────────────────────────────
-- 1: credits, all spent.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
  values (pg_temp.id('18062'), pg_temp.guest(), pg_temp.place(1), 20000, 'mxn', 'paid', 'acct_test_8062', 'voucher_200', 0, 0, now());
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id)
  values (pg_temp.id('28062'), pg_temp.guest(), pg_temp.place(1), 20000, 'mxn', false, repeat('c', 64), gen_random_uuid());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, gift_id, livemode, available_at) values
  (pg_temp.guest(), pg_temp.place(1), 'voucher', 20000, 'mxn', pg_temp.id('18062'), null, false, now()),
  (pg_temp.guest(), pg_temp.place(1), 'gift_out', -20000, 'mxn', null, pg_temp.id('28062'), false, now());
-- 2: a bill paid outside the app. 3: a bill still open.
insert into public.pay_bills (consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote, staff_key_hash,
                              deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents, held_at, paid_at)
  values (pg_temp.guest(), pg_temp.place(2), false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb, repeat('d', 64),
          now(), now(), 'cash', 0, 15000, 0, now(), now());
insert into public.pay_bills (consumer_id, place_id, livemode, currency, status, staff_key_hash, deadline_at, expires_at)
  values (pg_temp.guest(), pg_temp.place(3), false, 'mxn', 'open', repeat('e', 64), now() + interval '9 minutes', now() + interval '9 minutes');
-- 4: a purchase Stripe has not answered.
insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents)
  values (pg_temp.guest(), pg_temp.place(4), 20000, 'mxn', 'open', 'acct_test_8062', 'voucher_200', 0, 0);
-- 5: a live bid. 6 passed on it.
insert into public.wallet_bids (id, consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id, status)
  values (pg_temp.id('58062'), pg_temp.guest(), gen_random_uuid(), false, 'mxn', 20000, 3000, 3000, 0, now() + interval '9 minutes', 'pm_test8062', 'live');
insert into public.wallet_bid_places (bid_id, place_id, answer, answered_at) values
  (pg_temp.id('58062'), pg_temp.place(5), null, null), (pg_temp.id('58062'), pg_temp.place(6), 'not_now', now());
-- 7: money owed after the Merchant account ended; its guards are another test's.
alter table public.commerce_refunds disable trigger user;
insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
  select id, pg_temp.guest(), 5000, 'mxn', false from public.commerce_accounts where place_id = pg_temp.place(7);
-- 8: a visits card with 1 of 7. 9: a full one the guest left. 10: one they left part-filled.
insert into public.place_rewards (place_id, visits_to_fill, enabled)
  select pg_temp.place(n), 7, true from unnest(array[8, 9, 10]) n;
insert into public.reward_memberships (place_id, consumer_id, visits, visits_to_fill, full_at, left_at) values
  (pg_temp.place(8), pg_temp.guest(), 1, 7, null, null),
  (pg_temp.place(9), pg_temp.guest(), 7, 7, now(), now()),
  (pg_temp.place(10), pg_temp.guest(), 2, 7, null, now());
-- 11: added by hand, where credits are off. 12: a table for tomorrow. 13: nothing.
insert into public.wallet_loyalty_cards (consumer_id, place_id) values (pg_temp.guest(), pg_temp.place(11));
insert into public.reservations (consumer_id, place_id, reserved_at, party_size, status) values
  (pg_temp.guest(), pg_temp.place(12), now() + interval '1 day', 2, 'confirmed'),
  (pg_temp.guest(), pg_temp.place(13), now() - interval '1 day', 2, 'confirmed'),
  (pg_temp.guest(), pg_temp.place(13), now() + interval '1 day', 2, 'cancelled');

select is(pg_temp.reasons(1), 'credits', 'credits spent to zero keep the place');
select is(pg_temp.reasons(2), 'paid_bill', 'so does a bill paid outside the app');
select is(pg_temp.reasons(3), 'open_bill', 'an open bill');
select is(pg_temp.reasons(4), 'purchase_open', 'a purchase still settling');
select is(pg_temp.reasons(5), 'bid_open', 'a live bid sent there');
select is(pg_temp.reasons(6), 'none', 'but not at a place that passed on it');
select is(pg_temp.reasons(7), 'refund_owed', 'locked credit the guest is owed');
select is(pg_temp.reasons(8), 'visits_card', 'a running visits card');
select is(pg_temp.reasons(9), 'card_owed', 'a full card, also after leaving it');
select is(pg_temp.reasons(10), 'none', 'a part-filled card the guest left holds nothing');
select is(pg_temp.reasons(11), 'added', 'a card added by hand, with credits off');
select is(pg_temp.reasons(12), 'reservation_coming', 'a coming reservation');
select is(pg_temp.reasons(13), 'none', 'a past or cancelled one is not the guest''s place');
select is((select count(*)::integer from public.guest_own_places(pg_temp.guest(), false)), 10, 'the whole list is those ten');
select is((select count(*)::integer from public.guest_own_places(pg_temp.other(), false)), 0, 'and none is another guest''s');
select is((select count(*)::integer from public.guest_own_places(pg_temp.guest(), true) where reasons && array['credits', 'paid_bill', 'open_bill', 'purchase_open', 'bid_open', 'refund_owed']), 0,
  'test money never lists a place in live mode');

-- ── Removing ───────────────────────────────────────────────────────────────
-- Each of these also holds a pin, which a refusal must leave alone.
insert into public.wallet_loyalty_cards (consumer_id, place_id)
  select pg_temp.guest(), pg_temp.place(n) from unnest(array[1, 2, 3, 4, 5, 7, 9, 12]) n;
select is(pg_temp.remove(1), 'has_history', 'credits history refuses');
select is(pg_temp.remove(2), 'has_history', 'a paid bill refuses');
select is(pg_temp.remove(3), 'open_bill', 'an open bill refuses');
select is(pg_temp.remove(4), 'purchase_open', 'an open purchase refuses');
select is(pg_temp.remove(5), 'bid_open', 'a live bid refuses');
select is(pg_temp.remove(7), 'refund_owed', 'money owed refuses');
select is(pg_temp.remove(9), 'card_owed', 'a full card refuses');
select is(pg_temp.remove(12), 'reservation_coming', 'a coming reservation refuses');
select is((select count(*)::integer from public.wallet_loyalty_cards where consumer_id = pg_temp.guest()), 9, 'and no refusal took a pin off');

insert into public.wallet_loyalty_cards (consumer_id, place_id) values (pg_temp.guest(), pg_temp.place(8));
select is(pg_temp.remove(8) || ' ' || pg_temp.reasons(8), 'removed none', 'a pin and an unfilled card are both removed');
select is((select visits::integer from public.reward_memberships where place_id = pg_temp.place(8) and consumer_id = pg_temp.guest()), 1,
  'and the count is kept for coming back');

-- ── A push token's app ─────────────────────────────────────────────────────
select throws_ok(
  $$insert into public.consumer_push_tokens (consumer_id, install_id, token, app) values (pg_temp.guest(), 'i-8062', 't-8062', 'minni')$$,
  '23514', null, 'an app nobody knows is refused by the database');

select * from finish();
rollback;
