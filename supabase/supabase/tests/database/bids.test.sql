-- MESITA-6542 — Bids 1, the money rules. A guest bids MX$200, MX$500 or
-- MX$1,000 to the places they pick, at least two (MESITA-6646); the bonus
-- starts at 50% and falls 2 points a minute down to 20%, then stays there
-- until the bid ends (it lives 1 hour: 15 minutes of fall and 45 at 20%;
-- MESITA-6762, MESITA-6777); one live bid per guest; the first place that accepts gets it, and only if its credit lines
-- have room for the full credit (paid amount + bonus); every other place is
-- refused `taken`. Accept charges nothing in SQL: it opens the purchase row
-- (voucher bid, 5% fee) the off-session charge rides on; the win is written
-- only by wallet_bid_accept_close after the charge. The minute cron expires
-- live bids past their time and settles an accepting bid from its purchase.

begin;

create extension if not exists pgtap with schema public;

select plan(53);

-- Guests a (the main bid), b (expires), c (a failed charge); places 1 (small
-- room), 2 and 3 (room), 4 (bids switched off), 5 (in dollars).
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6542'), ('00000000-0000-4000-8000-0000000b6542'), ('00000000-0000-4000-8000-0000000c6542');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6542'), ('00000000-0000-4000-8000-0000000b6542'), ('00000000-0000-4000-8000-0000000c6542');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016542', 'mesita-6542-one', 'active', 'generating', 'MXN', 'Bids Probe One'),
  ('00000000-0000-4000-8000-000000026542', 'mesita-6542-two', 'active', 'generating', 'MXN', 'Bids Probe Two'),
  ('00000000-0000-4000-8000-000000036542', 'mesita-6542-three', 'active', 'generating', 'MXN', 'Bids Probe Three'),
  ('00000000-0000-4000-8000-000000046542', 'mesita-6542-four', 'active', 'generating', 'MXN', 'Bids Probe Four'),
  ('00000000-0000-4000-8000-000000056542', 'mesita-6542-five', 'active', 'generating', 'USD', 'Bids Probe Five');
update public.place_settings set bids = false where place_id = '00000000-0000-4000-8000-000000046542';

-- An approved MX$10,000 line on places 1, 2 and 3 (test mode).
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016542', 'acct_test_6542a', false, true),
  ('00000000-0000-4000-8000-000000026542', 'acct_test_6542b', false, true),
  ('00000000-0000-4000-8000-000000036542', 'acct_test_6542c', false, true);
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
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6542');
  -- MESITA-6751: a line is live only once the owner accepts it.
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6542', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016542');
select pg_temp.line('00000000-0000-4000-8000-000000026542');
select pg_temp.line('00000000-0000-4000-8000-000000036542');
-- Place 1 has MX$9,000 being paid: MX$1,000 of room.
insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents)
values ('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-000000016542', 900000, 'mxn', 'opening', false,
        'acct_test_6542a', 'voucher_1000', 0, 0);

create or replace function pg_temp.send(p_guest text, p_request text, p_amount int, p_places uuid[]) returns jsonb language sql as $$
  select public.wallet_bid_open(p_guest::uuid, p_request::uuid, p_amount, p_places, 'pm_test6542card', true, false)
$$;
create or replace function pg_temp.accept(p_bid uuid, p_place text) returns jsonb language sql as $$
  select public.wallet_bid_accept_open(p_bid, p_place::uuid, 'acct_test_6542')
$$;

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.wallet_bids', 'SELECT')
    and not has_table_privilege('authenticated', 'public.wallet_bids', 'SELECT')
    and not has_table_privilege('authenticated', 'public.wallet_bid_places', 'SELECT')
    and not has_table_privilege('authenticated', 'public.bid_config', 'SELECT'),
  'wallet_bids, wallet_bid_places and bid_config are EF-only');
select ok(
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.wallet_bids'::regclass, 'public.wallet_bid_places'::regclass, 'public.bid_config'::regclass)),
  'RLS is on for all three');
select ok(
  not has_function_privilege('authenticated', 'public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_accept_open(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_accept_close(uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_cancel(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_bids_expire()', 'EXECUTE'),
  'the bid RPCs are service role only');
select ok(exists (select 1 from public.admin_reset_preserve where table_name = 'bid_config'), 'a reset keeps bid_config');
select is((select array[start_bps, floor_bps, decay_bps_per_min, hold_min, min_places] from public.bid_config),
  array[5000, 2000, 200, 45, 2],
  'the numbers: start 50%, floor 20%, 2 points a minute, 45 minutes at the floor, at least 2 places (MESITA-6777)');

-- ━━━ The falling bonus ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now()), 5000, 'it starts at 50%');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '1 minute'), 4800, 'two points a minute');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '443.7 seconds'), 3521,
  'continuously: 7.395 minutes in is 35.21%');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '15 minutes'), 2000, 'at 15 minutes, the floor');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '30 minutes'), 2000,
  'at minute 30 it holds at 20% (MESITA-6777)');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '59 minutes'), 2000,
  'and it never goes under the floor');

-- ━━━ Sending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 30000,
  array['00000000-0000-4000-8000-000000026542'::uuid]) ->> 'code', 'bad_amount', 'only MX$200, MX$500 or MX$1,000');
select throws_ok(
  $$insert into public.wallet_bids (consumer_id, request_id, livemode, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
    values ('00000000-0000-4000-8000-0000000a6542', gen_random_uuid(), false, 70000, 10000, 2000, 200, now(), 'pm_x')$$,
  '23514', null, 'the table refuses any other amount too');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 100000,
  array[]::uuid[]) ->> 'code', 'no_places', 'a bid names its places');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 100000,
  array['00000000-0000-4000-8000-000000026542'::uuid]),
  jsonb_build_object('ok', false, 'code', 'too_few_places', 'min_places', 2),
  'a bid goes to at least two places (MESITA-6646)');
select is((select count(*)::int from public.wallet_bids), 0, 'and no bid was written');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 100000,
  array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000046542'::uuid, '00000000-0000-4000-8000-000000056542'::uuid]) -> 'place_ids',
  '["00000000-0000-4000-8000-000000046542"]'::jsonb,
  'a place with its bids switch off is refused by name (one in dollars takes bids since MESITA-6773: bids_by_currency.test.sql)');

create temp table bid_a as
  select (pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 100000,
    array['00000000-0000-4000-8000-000000016542'::uuid, '00000000-0000-4000-8000-000000026542'::uuid,
          '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'live', 'the bid is live');
select is((select expires_at - created_at from public.wallet_bids where id = (select id from bid_a)), interval '60 minutes',
  'with the production numbers it lives 60 minutes: 15 falling, 45 at 20% (MESITA-6777)');
select is(public.wallet_bid_team_stage_due(b.created_at, b.start_bps, b.floor_bps, b.decay_bps_per_min, b.expires_at, b.created_at + interval '54 minutes 59 seconds'),
  2::smallint, 'the team''s last push is not due at minute 54:59')
  from public.wallet_bids b where b.id = (select id from bid_a);
select is(public.wallet_bid_team_stage_due(b.created_at, b.start_bps, b.floor_bps, b.decay_bps_per_min, b.expires_at, b.created_at + interval '55 minutes'),
  3::smallint, 'it is due at minute 55, 5 minutes before the end, at 20%')
  from public.wallet_bids b where b.id = (select id from bid_a);
select is((select count(*)::int from public.wallet_bid_places where bid_id = (select id from bid_a)), 3, 'sent to the three places');
select is((pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 100000,
  array['00000000-0000-4000-8000-000000026542'::uuid]) ->> 'bid_id')::uuid, (select id from bid_a),
  'the same request again answers the same bid');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a002', 20000,
  array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'code',
  'live_bid', 'one live bid per guest');

-- ━━━ Another card on the live bid (MESITA-6762) ━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(not has_function_privilege('anon', 'public.wallet_bid_set_card(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_set_card(uuid, uuid, text)', 'EXECUTE'),
  'only the server changes a bid''s card');
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000b6542', (select id from bid_a), 'pm_other6542card') ->> 'code', 'not_found',
  'another guest cannot change it');
create temp table before_card as select * from public.wallet_bids where id = (select id from bid_a);
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000a6542', (select id from bid_a), 'pm_new6542card'),
  jsonb_build_object('ok', true, 'status', 'live'), 'the guest puts a new card on the live bid');
select is((select to_jsonb(b) - 'updated_at' from public.wallet_bids b where id = (select id from bid_a)),
  (select (to_jsonb(b) - 'updated_at') || '{"card_pm_id": "pm_new6542card"}' from before_card b),
  'only the card moved: the bonus, the end and the status stay');

-- ━━━ Accepting ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000046542') ->> 'code', 'not_found',
  'a place the bid was not sent to cannot accept it');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016542') ->> 'code', 'place_cap',
  'a place whose room is less than the full credit (MX$1,000 + MX$500 at 50%) cannot accept');
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'live', 'and the bid stays live');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 0, 'and no purchase row opened');

-- 7.395 minutes in: 35.21%.
update public.wallet_bids set created_at = now() - interval '443.7 seconds', expires_at = now() - interval '443.7 seconds' + interval '60 minutes'
 where id = (select id from bid_a);
create temp table won as select pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026542') as r;
select is((select r - 'purchase_id' - 'consumer_id' from won),
  jsonb_build_object('ok', true, 'status', 'accepting', 'bonus_bps', 3521, 'bonus_cents', 35200, 'amount_cents', 100000,
                     'currency', 'mxn', 'card_pm_id', 'pm_new6542card', 'livemode', false),
  'the first place to accept: 35.21%, MX$352 bonus in whole pesos');
select is(
  (select array[voucher, status, amount_cents::text, bonus_cents::text, application_fee_cents::text, request_id::text, stripe_account_id]
     from public.wallet_purchases where id = ((select r from won) ->> 'purchase_id')::uuid),
  array['bid', 'opening', '100000', '35200', '10000', (select id from bid_a)::text, 'acct_test_6542'],
  'its purchase row: the price, the bonus, Mesita''s 10% (owed, MESITA-6645), the bid as request, nothing charged yet');
select is((select array[status, accepted_place_id::text] from public.wallet_bids where id = (select id from bid_a)),
  array['accepting', '00000000-0000-4000-8000-000000026542'], 'the bid reads accepting, naming the place');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000036542') ->> 'code', 'taken',
  'every other place: Taken by another place');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026542') ->> 'replay', 'true',
  'the same place again replays, with no second purchase');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 1, 'one purchase row');
select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000a6542', (select id from bid_a)) ->> 'code', 'not_live',
  'the guest cannot cancel a bid a place is charging');
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000a6542', (select id from bid_a), 'pm_late6542card'),
  jsonb_build_object('ok', false, 'code', 'not_live', 'status', 'accepting'), 'nor change its card: the place is charging the one it read');
select is(public.wallet_bid_accept_close((select id from bid_a), 'accepted') ->> 'status', 'accepted',
  'the charge succeeded: the bid is won');
select is(public.wallet_bid_accept_close((select id from bid_a), 'failed') ->> 'code', 'not_accepting',
  'a won bid never fails afterwards');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000036542') ->> 'code', 'taken',
  'still taken for the others once won');

-- ━━━ Ending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_b as
  select (pg_temp.send('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-00000000b001', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
update public.wallet_bids set created_at = now() - interval '61 minutes', expires_at = now() - interval '1 minute'
 where id = (select id from bid_b);
select is(pg_temp.accept((select id from bid_b), '00000000-0000-4000-8000-000000026542') ->> 'code', 'expired',
  'no place can accept a bid past its time');
select is((select status from public.wallet_bids where id = (select id from bid_b)), 'expired', 'and it reads expired');
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000b6542', (select id from bid_b), 'pm_late6542card') ->> 'code', 'not_live',
  'an ended bid takes no new card');

create temp table bid_c as
  select (pg_temp.send('00000000-0000-4000-8000-0000000c6542', '00000000-0000-4000-8000-00000000c001', 50000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
create temp table won_c as select pg_temp.accept((select id from bid_c), '00000000-0000-4000-8000-000000036542') as r;
select is((select r ->> 'bonus_cents' from won_c), '25000', 'accepted at once: MX$500 at 50% is a MX$250 bonus');
update public.wallet_purchases set status = 'failed' where id = ((select r from won_c) ->> 'purchase_id')::uuid;

create temp table bid_d as
  select (pg_temp.send('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-00000000b002', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
update public.wallet_bids set created_at = now() - interval '65 minutes', expires_at = now() - interval '5 minutes'
 where id = (select id from bid_d);
select is(public.wallet_bids_expire(), jsonb_build_object('expired', 1, 'accepted', 0, 'failed', 1),
  'the cron: a live bid past its time expires; an accepting bid whose charge failed fails');
select is((select array[status, failure_code] from public.wallet_bids where id = (select id from bid_c)),
  array['failed', 'charge_failed'], 'the failed bid names why');
select is((select status from public.wallet_bids where id = (select id from bid_d)), 'expired', 'the late bid expired');

create temp table bid_e as
  select (pg_temp.send('00000000-0000-4000-8000-0000000c6542', '00000000-0000-4000-8000-00000000c002', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000c6542', (select id from bid_e)) ->> 'status', 'cancelled',
  'a guest cancels their own live bid');
select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000a6542', (select id from bid_e)) ->> 'code', 'not_found',
  'nobody else can');

select ok(
  (select active from cron.job where jobname = 'expire-bids' and schedule = '* * * * *'
      and command like '%public.wallet_bids_expire()%'),
  'the expire-bids job runs every minute');

select * from finish();
rollback;
