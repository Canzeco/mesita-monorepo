-- MESITA-6591 — A place-side refusal on Accept leaves the bid live (money: an
-- Accept charges the guest's card off-session). When the accepting place's
-- own Stripe account refused (not a card error), or Mesita aborted before
-- confirming, business-bid-accept releases the purchase row with a
-- stripe_error that starts `bid_place:` and calls wallet_bid_accept_release:
-- the bid reads live again for every place, and the next Accept opens a new
-- purchase row. Only that place, only that kind of release; a card decline
-- still fails the bid, and the minute cron applies the same rule.

begin;

create extension if not exists pgtap with schema public;

select plan(18);

-- Guests a (released by the place, then accepted by another), b (released,
-- left to the cron), c (a real decline) and d (released after its time);
-- places 1 and 2, each with an approved MX$10,000 line.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6591'), ('00000000-0000-4000-8000-0000000b6591'),
  ('00000000-0000-4000-8000-0000000c6591'), ('00000000-0000-4000-8000-0000000d6591');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6591'), ('00000000-0000-4000-8000-0000000b6591'),
  ('00000000-0000-4000-8000-0000000c6591'), ('00000000-0000-4000-8000-0000000d6591');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016591', 'mesita-6591-one', 'active', 'generating', 'MXN', 'Release Probe One'),
  ('00000000-0000-4000-8000-000000026591', 'mesita-6591-two', 'active', 'generating', 'MXN', 'Release Probe Two');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016591', 'acct_test_6591a', false, true),
  ('00000000-0000-4000-8000-000000026591', 'acct_test_6591b', false, true);

create or replace function pg_temp.line(p_place uuid) returns jsonb language plpgsql as $$
declare
  v_line uuid;
begin
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1000000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', now() - interval '1 day')
  returning id into v_line;
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6591', 'standard');
  -- MESITA-6751: a line is live only once the owner accepts it.
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6591', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016591');
select pg_temp.line('00000000-0000-4000-8000-000000026591');

create or replace function pg_temp.send(p_guest text, p_request text) returns uuid language sql as $$
  select (public.wallet_bid_open(p_guest::uuid, p_request::uuid, 20000,
    array['00000000-0000-4000-8000-000000016591'::uuid, '00000000-0000-4000-8000-000000026591'::uuid],
    'pm_test6591card', false, false, 'mxn') ->> 'bid_id')::uuid
$$;
create or replace function pg_temp.accept(p_bid uuid, p_place text) returns jsonb language sql as $$
  select public.wallet_bid_accept_open(p_bid, p_place::uuid, 'acct_test_6591')
$$;
-- What bid-charge.ts does to the row: release it (opening/open → failed).
create or replace function pg_temp.fail_row(p_bid uuid, p_error text) returns void language sql as $$
  update public.wallet_purchases set status = 'failed', stripe_error = p_error
   where id = (select purchase_id from public.wallet_bids where id = p_bid)
$$;

select ok(
  not has_function_privilege('authenticated', 'public.wallet_bid_accept_release(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_bid_accept_release(uuid, uuid)', 'EXECUTE'),
  'wallet_bid_accept_release is service role only');

-- ━━━ Released by the place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_a as select pg_temp.send('00000000-0000-4000-8000-0000000a6591', '00000000-0000-4000-8000-00000000a591') as id;
select pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016591');
select is(public.wallet_bid_accept_release((select id from bid_a), '00000000-0000-4000-8000-000000016591') ->> 'code',
  'purchase_open', 'no release while the purchase can still be paid');
select pg_temp.fail_row((select id from bid_a), 'bid_place:account_invalid');
create temp table released_a as
  select purchase_id as id from public.wallet_bids where id = (select id from bid_a);
select is(public.wallet_bid_accept_release((select id from bid_a), '00000000-0000-4000-8000-000000026591') ->> 'code',
  'not_accepting', 'only the accepting place releases');
select is(public.wallet_bid_accept_release((select id from bid_a), '00000000-0000-4000-8000-000000016591'),
  jsonb_build_object('ok', true, 'status', 'live'), 'the place''s own refusal puts the bid back to live');
select is(
  (select array[status, accepted_place_id::text, accepted_at::text, bonus_cents::text, purchase_id::text, failure_code, ended_at::text]
     from public.wallet_bids where id = (select id from bid_a)),
  array['live', null, null, null, null, null, null]::text[],
  'with no place, bonus, purchase or failure');
select is(public.wallet_bid_accept_release((select id from bid_a), '00000000-0000-4000-8000-000000016591') ->> 'code',
  'not_accepting', 'a second release changes nothing');

create temp table won_a as select pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026591') as r;
select is((select r ->> 'status' from won_a), 'accepting', 'another place accepts the live bid');
select isnt((select request_id from public.wallet_purchases where id = ((select r from won_a) ->> 'purchase_id')::uuid),
  (select id from bid_a), 'on a new purchase row under a fresh request_id');
select is((select count(*)::int from public.wallet_purchases
            where consumer_id = '00000000-0000-4000-8000-0000000a6591' and voucher = 'bid'), 2,
  'the released row stays failed beside it');
select is(public.wallet_bid_accept_close((select id from bid_a), 'failed', 'purchase_failed', (select id from released_a)) ->> 'code',
  'not_accepting', 'a stale press on the released purchase never fails the bid the other place holds');
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'accepting',
  'the bid still reads accepting');
select is(public.wallet_bid_accept_close((select id from bid_a), 'accepted', null, ((select r from won_a) ->> 'purchase_id')::uuid) ->> 'status', 'accepted',
  'and its charge wins the bid');

-- ━━━ The cron ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_b as select pg_temp.send('00000000-0000-4000-8000-0000000b6591', '00000000-0000-4000-8000-00000000b591') as id;
select pg_temp.accept((select id from bid_b), '00000000-0000-4000-8000-000000016591');
select pg_temp.fail_row((select id from bid_b), 'bid_place:pi_write');

create temp table bid_c as select pg_temp.send('00000000-0000-4000-8000-0000000c6591', '00000000-0000-4000-8000-00000000c591') as id;
select pg_temp.accept((select id from bid_c), '00000000-0000-4000-8000-000000016591');
select pg_temp.fail_row((select id from bid_c), 'card_declined:insufficient_funds');
select is(public.wallet_bid_accept_release((select id from bid_c), '00000000-0000-4000-8000-000000016591') ->> 'code',
  'purchase_open', 'a card decline is never released');

create temp table bid_d as select pg_temp.send('00000000-0000-4000-8000-0000000d6591', '00000000-0000-4000-8000-00000000d591') as id;
select pg_temp.accept((select id from bid_d), '00000000-0000-4000-8000-000000016591');
select pg_temp.fail_row((select id from bid_d), 'bid_place:fee_moved');
update public.wallet_bids set created_at = now() - interval '45 minutes', expires_at = now() - interval '5 minutes'
 where id = (select id from bid_d);

select public.wallet_bids_expire();
select is((select array[status, accepted_place_id::text, purchase_id::text] from public.wallet_bids where id = (select id from bid_b)),
  array['live', null, null]::text[], 'the cron puts a bid left accepting on a place-side release back to live');
select is(
  (select array[b.status, b.failure_code, (select answer from public.wallet_bid_places k where k.bid_id = b.id and k.place_id = '00000000-0000-4000-8000-000000016591')]
     from public.wallet_bids b where b.id = (select id from bid_c)),
  array['live', null, 'card_declined']::text[],
  'a card decline ends that place''s Accept, never released: the bid is live for the other place (MESITA-7662)');
select is((select status from public.wallet_bids where id = (select id from bid_d)), 'expired',
  'a place-side release past the bid''s time reads expired, not failed');
select is(pg_temp.accept((select id from bid_b), '00000000-0000-4000-8000-000000016591') ->> 'status', 'accepting',
  'the same place can accept again');
select is((select count(*)::int from public.wallet_purchases
            where consumer_id = '00000000-0000-4000-8000-0000000b6591' and voucher = 'bid' and status = 'opening'), 1,
  'on one new open purchase row');

select * from finish();
rollback;
