-- MESITA-6588 — Bids obey a place's closure and voucher switches (money: an
-- Accept charges the guest's card off-session). A closed place
-- (places.closed_at set), a place whose vouchers Mesita stopped
-- (place_settings.admin_vouchers_off) and a place whose owner switched card
-- payments off (place_settings.stripe_payments off) take no bid:
-- wallet_bid_open refuses each by name, and wallet_bid_accept_open refuses
-- each under the bid's lock, before any purchase row opens, with place_off.
-- An open place still accepts.

begin;

create extension if not exists pgtap with schema public;

select plan(12);

-- Guests a (a bid sent while every place was open) and b (a bid sent after);
-- places 1 (to be closed), 2 (Mesita's vouchers off), 3 (card payments off)
-- and 4 (open, with room).
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6588'), ('00000000-0000-4000-8000-0000000b6588');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6588'), ('00000000-0000-4000-8000-0000000b6588');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016588', 'mesita-6588-one', 'active', 'generating', 'MXN', 'Gates Probe One'),
  ('00000000-0000-4000-8000-000000026588', 'mesita-6588-two', 'active', 'generating', 'MXN', 'Gates Probe Two'),
  ('00000000-0000-4000-8000-000000036588', 'mesita-6588-three', 'active', 'generating', 'MXN', 'Gates Probe Three'),
  ('00000000-0000-4000-8000-000000046588', 'mesita-6588-four', 'active', 'generating', 'MXN', 'Gates Probe Four');

insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016588', 'acct_test_6588a', false, true),
  ('00000000-0000-4000-8000-000000026588', 'acct_test_6588b', false, true),
  ('00000000-0000-4000-8000-000000036588', 'acct_test_6588c', false, true),
  ('00000000-0000-4000-8000-000000046588', 'acct_test_6588d', false, true);

-- An approved MX$10,000 line on every place (test mode), so the room is
-- never the reason an Accept is refused.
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
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6588', 'standard');
  -- MESITA-6751: a line is live only once the owner accepts it.
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6588', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016588');
select pg_temp.line('00000000-0000-4000-8000-000000026588');
select pg_temp.line('00000000-0000-4000-8000-000000036588');
select pg_temp.line('00000000-0000-4000-8000-000000046588');

create or replace function pg_temp.send(p_guest text, p_request text, p_places uuid[]) returns jsonb language sql as $$
  select public.wallet_bid_open(p_guest::uuid, p_request::uuid, 200000, p_places, 'pm_test6588card', false, false, 'mxn')
$$;
create or replace function pg_temp.accept(p_bid uuid, p_place text) returns jsonb language sql as $$
  select public.wallet_bid_accept_open(p_bid, p_place::uuid, 'acct_test_6588')
$$;

-- ━━━ A bid sent while every place was open ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_a as
  select (pg_temp.send('00000000-0000-4000-8000-0000000a6588', '00000000-0000-4000-8000-00000000a001',
    array['00000000-0000-4000-8000-000000016588'::uuid, '00000000-0000-4000-8000-000000026588'::uuid,
          '00000000-0000-4000-8000-000000036588'::uuid, '00000000-0000-4000-8000-000000046588'::uuid]) ->> 'bid_id')::uuid as id;
select isnt((select id from bid_a), null, 'four open places take the bid');

-- Then place 1 closes, Mesita stops place 2's vouchers, and place 3's owner
-- switches card payments off.
-- (Written directly; admin_close_place would also switch Mesita's vouchers
-- off. The close pauses the place, MESITA-7097, which alone refuses a bid.)
update public.places set closed_at = now(), closed_by = '00000000-0000-4000-8000-0000000a6588', closed_note = 'MESITA-6588 probe'
 where id = '00000000-0000-4000-8000-000000016588';
update public.place_settings set admin_vouchers_off = true where place_id = '00000000-0000-4000-8000-000000026588';
update public.place_settings set stripe_payments = false where place_id = '00000000-0000-4000-8000-000000036588';

-- ━━━ Accept ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016588') ->> 'ok', 'false',
  'a closed place cannot accept');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026588') ->> 'code', 'place_off',
  'a place whose vouchers Mesita stopped cannot accept');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000036588') ->> 'code', 'place_off',
  'a place whose card payments are off cannot accept');
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'live', 'and the bid stays live');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 0,
  'and no purchase row opened: nothing can be charged');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000046588') ->> 'status', 'accepting',
  'the open place still accepts');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000046588') ->> 'replay', 'true',
  'and its replay still answers');

-- ━━━ Send ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.send('00000000-0000-4000-8000-0000000b6588', '00000000-0000-4000-8000-00000000b001',
    array['00000000-0000-4000-8000-000000016588'::uuid, '00000000-0000-4000-8000-000000026588'::uuid,
          '00000000-0000-4000-8000-000000036588'::uuid, '00000000-0000-4000-8000-000000046588'::uuid]),
  jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids',
    '["00000000-0000-4000-8000-000000016588", "00000000-0000-4000-8000-000000026588", "00000000-0000-4000-8000-000000036588"]'::jsonb),
  'a new bid refuses the closed, voucher-off and card-off places by name');
select is((select count(*)::int from public.wallet_bids where consumer_id = '00000000-0000-4000-8000-0000000b6588'), 0,
  'and no bid was written');

-- Mesita reopens place 1, enables it (closing paused it, MESITA-7097) and turns place 2's vouchers back on: they take
-- bids again.
update public.places set closed_at = null, closed_by = null, closed_note = null, status = 'active' where id = '00000000-0000-4000-8000-000000016588';
update public.place_settings set admin_vouchers_off = false where place_id = '00000000-0000-4000-8000-000000026588';
select is(pg_temp.send('00000000-0000-4000-8000-0000000b6588', '00000000-0000-4000-8000-00000000b002',
    array['00000000-0000-4000-8000-000000016588'::uuid, '00000000-0000-4000-8000-000000026588'::uuid]) ->> 'ok', 'true',
  'a reopened place takes bids again');
select is(pg_temp.send('00000000-0000-4000-8000-0000000b6588', '00000000-0000-4000-8000-00000000b003',
    array['00000000-0000-4000-8000-000000036588'::uuid]) ->> 'code', 'place_unavailable',
  'card payments still off: still refused');

select * from finish();
rollback;
