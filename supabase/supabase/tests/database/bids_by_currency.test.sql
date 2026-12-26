-- MESITA-6773 — Bids in the USA (money). A bid is in its places' currency:
-- MX$200 or MX$2,000 in pesos, US$10 or US$100 in dollars (MESITA-7662: the
-- Small and Big sizes), nothing in any other currency. One currency per bid: a pick in two is
-- refused mixed_currency, and an amount picked in another currency than the
-- places' is refused currency_mismatch. The bid is written in the places'
-- currency, never a hard-coded 'mxn', and an Accept fixes the bonus in whole
-- dollars, rounded down.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

-- Guests a and b; places 1 and 2 in dollars, 3 in pesos, 4 in Canadian dollars.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a6773'), ('00000000-0000-4000-8000-0000000b6773');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a6773'), ('00000000-0000-4000-8000-0000000b6773');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016773', 'mesita-6773-one', 'active', 'generating', 'USD', 'Dollar Probe One'),
  ('00000000-0000-4000-8000-000000026773', 'mesita-6773-two', 'active', 'generating', 'USD', 'Dollar Probe Two'),
  ('00000000-0000-4000-8000-000000036773', 'mesita-6773-three', 'active', 'generating', 'MXN', 'Peso Probe Three'),
  ('00000000-0000-4000-8000-000000046773', 'mesita-6773-four', 'active', 'generating', 'CAD', 'Loonie Probe Four');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016773', 'acct_test_6773a', false, true),
  ('00000000-0000-4000-8000-000000026773', 'acct_test_6773b', false, true);

-- An approved US$1,000 line on places 1 and 2 (test mode, the dollar's own
-- rate): a place with no room cannot be picked (MESITA-7662).
create or replace function pg_temp.usd_line(p_place uuid) returns jsonb language plpgsql as $$
declare
  v_line uuid;
begin
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, false, gen_random_uuid(), 100000, 'usd', 1, current_date, 'identity', 100000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', now() - interval '1 day')
  returning id into v_line;
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6773', 'standard');
  return public.place_credit_line_accept(v_line, p_place, false, 1, current_date, 'identity', 100000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6773', null, null, null);
end
$$;
select pg_temp.usd_line('00000000-0000-4000-8000-000000016773');
select pg_temp.usd_line('00000000-0000-4000-8000-000000026773');

create or replace function pg_temp.send(p_request text, p_amount int, p_places uuid[], p_currency text) returns jsonb language sql as $$
  select public.wallet_bid_open('00000000-0000-4000-8000-0000000a6773'::uuid, p_request::uuid, p_amount, p_places,
                                'pm_test6773card', false, false, p_currency)
$$;

-- ━━━ The amounts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_amounts('mxn'), array[20000, 200000], 'pesos: MX$200 and MX$2,000');
select is(public.wallet_bid_amounts('USD'), array[1000, 10000], 'dollars: US$10 and US$100');
select is(public.wallet_bid_amounts('cad'), '{}'::integer[], 'no amount in any other currency: bids are off there');
select ok(
  not has_function_privilege('authenticated', 'public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text)', 'EXECUTE'),
  'the currency form of wallet_bid_open is service role only');

-- ━━━ The table ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
    values ('00000000-0000-4000-8000-0000000a6773', gen_random_uuid(), false, 'mxn', 2000, 5000, 2000, 200, now(), 'pm_x')$$,
  '23514', null, 'the table refuses MX$20: not a peso amount');
select throws_ok(
  $$insert into public.wallet_bids (consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
    values ('00000000-0000-4000-8000-0000000a6773', gen_random_uuid(), false, 'usd', 100000, 5000, 2000, 200, now(), 'pm_x')$$,
  '23514', null, 'and US$1,000: not a dollar amount');

-- ━━━ Sending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.send('00000000-0000-4000-8000-00000000a001', 100000,
  array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000026773'::uuid], 'usd') ->> 'code',
  'bad_amount', 'US$1,000 is not a dollar amount');
select is(pg_temp.send('00000000-0000-4000-8000-00000000a001', 1000,
  array['00000000-0000-4000-8000-000000046773'::uuid, '00000000-0000-4000-8000-000000016773'::uuid], 'cad') ->> 'code',
  'bad_amount', 'no amount is a Canadian bid');
select is(pg_temp.send('00000000-0000-4000-8000-00000000a001', 1000,
  array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000046773'::uuid], 'usd') -> 'place_ids',
  '["00000000-0000-4000-8000-000000046773"]'::jsonb, 'a place in a currency bids are off in is refused by name');
select is(pg_temp.send('00000000-0000-4000-8000-00000000a001', 20000,
  array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000036773'::uuid], 'mxn') ->> 'code',
  'mixed_currency', 'a pick in pesos and dollars is refused: one currency per bid');
select is(pg_temp.send('00000000-0000-4000-8000-00000000a001', 20000,
  array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000026773'::uuid], 'mxn'),
  jsonb_build_object('ok', false, 'code', 'currency_mismatch', 'currency', 'usd'),
  'MX$200 to two dollar places is refused, naming their currency');
select is(public.wallet_bid_open('00000000-0000-4000-8000-0000000a6773'::uuid, '00000000-0000-4000-8000-00000000a001'::uuid, 20000,
  array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000026773'::uuid], 'pm_test6773card', false, false, null) ->> 'code',
  'currency_mismatch', 'a call with a null currency bids in pesos, so its MX$200 never becomes dollars');
select is((select count(*)::int from public.wallet_bids where consumer_id = '00000000-0000-4000-8000-0000000a6773'), 0,
  'no bid was written');

-- The Small Bid's bonus is read from bid_config when the bid is sent: 41.5%
-- here, so US$10 owes US$4.15 of bonus.
update public.bid_config set small_bonus_bps = 4150;
create temp table bid_us as
  select (pg_temp.send('00000000-0000-4000-8000-00000000a001', 1000,
    array['00000000-0000-4000-8000-000000016773'::uuid, '00000000-0000-4000-8000-000000026773'::uuid], 'usd') ->> 'bid_id')::uuid as id;
select is((select array[status, currency, amount_cents::text] from public.wallet_bids where id = (select id from bid_us)),
  array['live', 'usd', '1000'], 'US$10 to two dollar places: a live bid in dollars');

-- ━━━ Accepting ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- 8 minutes in, the bonus is still the 41.5% it was sent at: US$4.15, paid as US$4.
update public.wallet_bids set created_at = now() - interval '8 minutes', expires_at = now() + interval '2 minutes'
 where id = (select id from bid_us);
create temp table won as
  select public.wallet_bid_accept_open((select id from bid_us), '00000000-0000-4000-8000-000000016773', 'acct_test_6773a') as r;
select is((select r - 'purchase_id' - 'consumer_id' from won),
  jsonb_build_object('ok', true, 'status', 'accepting', 'bonus_bps', 4150, 'bonus_cents', 400, 'amount_cents', 1000,
                     'currency', 'usd', 'card_pm_id', 'pm_test6773card', 'livemode', false),
  'accepted at 41.5%: the bonus is US$4 in whole dollars, rounded down from US$4.15');
select is(
  (select array[currency, amount_cents::text, bonus_cents::text, application_fee_cents::text]
     from public.wallet_purchases where id = ((select r from won) ->> 'purchase_id')::uuid),
  array['usd', '1000', '400', '50'],
  'its purchase is in dollars: US$10, the US$4 bonus, Mesita''s 5% (US$0.50)');

-- A bid whose currency bids are off in is never accepted (written by hand,
-- past the CHECK: wallet_bid_open never writes one).
alter table public.wallet_bids drop constraint wallet_bids_amount_by_currency_check;
insert into public.wallet_bids (id, consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
values ('00000000-0000-4000-8000-00000000c673', '00000000-0000-4000-8000-0000000b6773', gen_random_uuid(), false, 'cad', 2000, 5000, 2000, 200,
        now() + interval '1 hour', 'pm_test6773card');
insert into public.wallet_bid_places (bid_id, place_id) values ('00000000-0000-4000-8000-00000000c673', '00000000-0000-4000-8000-000000046773');
select is(public.wallet_bid_accept_open('00000000-0000-4000-8000-00000000c673', '00000000-0000-4000-8000-000000046773', 'acct_test_6773d') ->> 'code',
  'currency_mismatch', 'a Canadian bid is refused at Accept: bids are off in that currency');

select * from finish();
rollback;
