-- MESITA-7662 — the fixed bid, the money rules (first written for
-- MESITA-6542). A guest sends a Small Bid (MX$200, +30%) or a Big Bid
-- (MX$2,000, +40%; MESITA-7787) to the places they pick, at least two; the bonus never
-- moves and the bid lives 10 minutes; one live bid per guest. A place with
-- no room for the full credit (price + bonus) cannot be picked. Each place
-- answers Not now (final) or Accept; the first Accept gets it and every
-- other place is refused `taken`. Accept charges nothing in SQL: it opens the
-- purchase row (voucher bid, 5% fee) the off-session charge rides on; the win
-- is written only by wallet_bid_accept_close after the charge. A card the
-- bank refuses ends that place's Accept only: the bid goes back to live for
-- the places that have not answered, and fails when none is left. The minute
-- cron expires live bids past their time and settles an accepting bid from
-- its purchase. A bid of the falling model still reads by its own numbers.

begin;

create extension if not exists pgtap with schema public;

select plan(84);

-- Guests a (the main bid), b (expires), c (a refused card); places 1 (small
-- room), 2 and 3 (room), 4 (bids switched off), 5 (in dollars, no limit).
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

-- An approved MX$10,000 line on places 1, 2, 3 and 4 (test mode).
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016542', 'acct_test_6542a', false, true),
  ('00000000-0000-4000-8000-000000026542', 'acct_test_6542b', false, true),
  ('00000000-0000-4000-8000-000000036542', 'acct_test_6542c', false, true),
  ('00000000-0000-4000-8000-000000046542', 'acct_test_6542d', false, true);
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
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6542', 'standard');
  -- MESITA-6751: a line is live only once the owner accepts it.
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6542', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016542');
select pg_temp.line('00000000-0000-4000-8000-000000026542');
select pg_temp.line('00000000-0000-4000-8000-000000036542');
select pg_temp.line('00000000-0000-4000-8000-000000046542');
-- Place 1 has MX$9,000 being paid: MX$1,000 of room.
insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents)
values ('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-000000016542', 900000, 'mxn', 'opening', false,
        'acct_test_6542a', 'voucher_1000', 0, 0);

create or replace function pg_temp.send(p_guest text, p_request text, p_amount int, p_places uuid[]) returns jsonb language sql as $$
  select public.wallet_bid_open(p_guest::uuid, p_request::uuid, p_amount, p_places, 'pm_test6542card', true, false, 'mxn')
$$;
create or replace function pg_temp.accept(p_bid uuid, p_place text) returns jsonb language sql as $$
  select public.wallet_bid_accept_open(p_bid, p_place::uuid, 'acct_test_6542')
$$;
create or replace function pg_temp.not_now(p_bid uuid, p_place text) returns jsonb language sql as $$
  select public.wallet_bid_decline(p_bid, p_place::uuid, '00000000-0000-4000-8000-0000000a6542'::uuid)
$$;
create or replace function pg_temp.answer(p_bid uuid, p_place text) returns text language sql as $$
  select coalesce(answer, '-') from public.wallet_bid_places where bid_id = p_bid and place_id = p_place::uuid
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
  not has_function_privilege('authenticated', 'public.wallet_bid_open(uuid, uuid, integer, uuid[], text, boolean, boolean, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_accept_open(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_accept_close(uuid, text, text, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_cancel(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_bids_expire()', 'EXECUTE'),
  'the bid RPCs are service role only');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_decline(uuid, uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_decline(uuid, uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_bid_place_room(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_place_room(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_bid_places_room(uuid[], boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'internal.wallet_bid_card_declined(uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_bid_decline(uuid, uuid, uuid)', 'EXECUTE'),
  'Not now, the room reads and the refused-card rule are the server''s only (MESITA-7662)');
select ok(exists (select 1 from public.admin_reset_preserve where table_name = 'bid_config'), 'a reset keeps bid_config');
select is((select array[small_bonus_bps, big_bonus_bps, life_min, min_places] from public.bid_config),
  array[3000, 4000, 10, 2],
  'the numbers: Small +30%, Big +40% (MESITA-7787), 10 minutes, at least 2 places (MESITA-7662)');
select is(public.wallet_bid_amounts('mxn'), array[20000, 200000], 'two sizes in pesos: MX$200 and MX$2,000');

-- ━━━ The bonus ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_bonus_bps(now(), 6000, 6000, 0, now()), 6000, 'a fixed bid starts at its bonus');
select is(public.wallet_bid_bonus_bps(now(), 6000, 6000, 0, now() + interval '9 minutes 59 seconds'), 6000,
  'and holds it to its last second: it never falls');
-- A bid sent before MESITA-7662 still reads by its own falling numbers.
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '443.7 seconds'), 3521,
  'a bid of the falling model: 7.395 minutes in is 35.21%');
select is(public.wallet_bid_bonus_bps(now(), 5000, 2000, 200, now() + interval '59 minutes'), 2000,
  'and it never goes under its floor');

-- ━━━ A place's room ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_place_room('00000000-0000-4000-8000-000000016542', false), 100000::bigint,
  'place 1: MX$10,000 of limit less MX$9,000 being paid is MX$1,000 of room');
select is(public.wallet_bid_place_room('00000000-0000-4000-8000-000000026542', false), 1000000::bigint,
  'place 2: the whole MX$10,000');
select is(public.wallet_bid_place_room('00000000-0000-4000-8000-000000056542', false), 0::bigint,
  'a place with no limit has no room');
select is(
  (select jsonb_object_agg(right(place_id::text, 5), room_cents) from public.wallet_bid_places_room(
    array['00000000-0000-4000-8000-000000016542'::uuid, '00000000-0000-4000-8000-000000056542'::uuid,
          '00000000-0000-4000-8000-000000016542'::uuid], false)),
  '{"16542": 100000, "56542": 0}'::jsonb, 'the list read answers each place once');

-- ━━━ Sending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 50000,
  array['00000000-0000-4000-8000-000000026542'::uuid]) ->> 'code', 'bad_amount',
  'only MX$200 or MX$2,000: MX$500, an amount of the falling model, is refused');
select throws_ok(
  $$insert into public.wallet_bids (consumer_id, request_id, livemode, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
    values ('00000000-0000-4000-8000-0000000a6542', gen_random_uuid(), false, 70000, 5000, 5000, 0, now(), 'pm_x')$$,
  '23514', null, 'the table refuses an amount never sold');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 200000,
  array[]::uuid[]) ->> 'code', 'no_places', 'a bid names its places');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 200000,
  array['00000000-0000-4000-8000-000000026542'::uuid]),
  jsonb_build_object('ok', false, 'code', 'too_few_places', 'min_places', 2),
  'a bid goes to at least two places (MESITA-6646)');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 200000,
  array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000046542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]),
  jsonb_build_object('ok', false, 'code', 'place_unavailable', 'place_ids', '["00000000-0000-4000-8000-000000046542"]'::jsonb),
  'a place with its bids switch off is refused by name');
select is(pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 200000,
  array['00000000-0000-4000-8000-000000016542'::uuid, '00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]),
  jsonb_build_object('ok', false, 'code', 'place_unavailable', 'reason', 'no_bids_left',
                     'place_ids', '["00000000-0000-4000-8000-000000016542"]'::jsonb),
  'a place with no Big Bid left (MX$1,000 of room, MX$2,800 owed) cannot be picked, by name (MESITA-7662)');
select is((select count(*)::int from public.wallet_bids), 0, 'and no bid was written');

-- The Small Bid still fits place 1: MX$260 owed, MX$1,000 of room.
create temp table bid_a as
  select (pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 20000,
    array['00000000-0000-4000-8000-000000016542'::uuid, '00000000-0000-4000-8000-000000026542'::uuid,
          '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'live', 'the bid is live');
select is((select expires_at - created_at from public.wallet_bids where id = (select id from bid_a)), interval '10 minutes',
  'it lives 10 minutes');
select is((select array[start_bps, floor_bps, decay_bps_per_min] from public.wallet_bids where id = (select id from bid_a)),
  array[3000, 3000, 0], 'a Small Bid carries +30%, fixed: start = floor, no fall');
select is(public.wallet_bid_team_stage_due(b.created_at, b.start_bps, b.floor_bps, b.decay_bps_per_min, b.expires_at, b.created_at + interval '9 minutes 30 seconds'),
  1::smallint, 'the team is told once: no second or last push, even in its last minute')
  from public.wallet_bids b where b.id = (select id from bid_a);
select is((select count(*)::int from public.wallet_bid_places where bid_id = (select id from bid_a) and answer is null), 3,
  'sent to the three places, none has answered');
select is((pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a001', 20000,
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

-- ━━━ Not now ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.not_now((select id from bid_a), '00000000-0000-4000-8000-000000046542') ->> 'code', 'not_found',
  'a place the bid was not sent to cannot pass on it');
select is(pg_temp.not_now((select id from bid_a), '00000000-0000-4000-8000-000000036542'),
  jsonb_build_object('ok', true, 'status', 'not_now', 'bid_status', 'live'),
  'place 3 says Not now: the bid stays live for the others');
select is(
  (select array[answer, (answered_at is not null)::text, answered_by::text] from public.wallet_bid_places
    where bid_id = (select id from bid_a) and place_id = '00000000-0000-4000-8000-000000036542'),
  array['not_now', 'true', '00000000-0000-4000-8000-0000000a6542'], 'its answer is written, with who and when');
select is(pg_temp.not_now((select id from bid_a), '00000000-0000-4000-8000-000000036542') ->> 'replay', 'true',
  'a second press changes nothing');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000036542') ->> 'code', 'passed',
  'Not now is final: that place cannot accept this bid afterwards');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 0, 'and nothing opened to charge');

-- ━━━ Accepting ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000046542') ->> 'code', 'not_found',
  'a place the bid was not sent to cannot accept it');
-- Place 1's room shrinks to MX$100 after the bid was sent: Accept checks again.
update public.wallet_purchases set amount_cents = 990000
 where place_id = '00000000-0000-4000-8000-000000016542' and voucher = 'voucher_1000';
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016542') ->> 'code', 'place_cap',
  'a place whose room no longer holds the full credit (MX$200 + MX$60) cannot accept');
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'live', 'and the bid stays live');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 0, 'and no purchase row opened');

-- 9 minutes in: the bonus is still +30%.
update public.wallet_bids set created_at = now() - interval '9 minutes', expires_at = now() + interval '1 minute'
 where id = (select id from bid_a);
create temp table won as select pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026542') as r;
select is((select r - 'purchase_id' - 'consumer_id' from won),
  jsonb_build_object('ok', true, 'status', 'accepting', 'bonus_bps', 3000, 'bonus_cents', 6000, 'amount_cents', 20000,
                     'currency', 'mxn', 'card_pm_id', 'pm_new6542card', 'livemode', false),
  'the first place to accept, 9 minutes in: still +30%, a MX$60 bonus');
select is(
  (select array[voucher, status, amount_cents::text, bonus_cents::text, application_fee_cents::text, request_id::text, stripe_account_id]
     from public.wallet_purchases where id = ((select r from won) ->> 'purchase_id')::uuid),
  array['bid', 'opening', '20000', '6000', '1000', (select id from bid_a)::text, 'acct_test_6542'],
  'its purchase row: the price, the bonus, Mesita''s 5% (MESITA-7647), the bid as request, nothing charged yet');
select is((select array[status, accepted_place_id::text] from public.wallet_bids where id = (select id from bid_a)),
  array['accepting', '00000000-0000-4000-8000-000000026542'], 'the bid reads accepting, naming the place');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016542') ->> 'code', 'taken',
  'every other place: Taken by another place');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026542') ->> 'replay', 'true',
  'the same place again replays, with no second purchase');
select is((select count(*)::int from public.wallet_purchases where voucher = 'bid'), 1, 'one purchase row');
select is(pg_temp.not_now((select id from bid_a), '00000000-0000-4000-8000-000000016542') ->> 'code', 'taken',
  'another place cannot pass on a bid being charged');
select is(pg_temp.not_now((select id from bid_a), '00000000-0000-4000-8000-000000026542') ->> 'code', 'in_progress',
  'nor can the place that is charging it');
select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000a6542', (select id from bid_a)) ->> 'code', 'not_live',
  'the guest cannot cancel a bid a place is charging');
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000a6542', (select id from bid_a), 'pm_late6542card'),
  jsonb_build_object('ok', false, 'code', 'not_live', 'status', 'accepting'), 'nor change its card: the place is charging the one it read');
select is(public.wallet_bid_accept_close((select id from bid_a), 'accepted') ->> 'status', 'accepted',
  'the charge succeeded: the bid is won');
select is(
  array[pg_temp.answer((select id from bid_a), '00000000-0000-4000-8000-000000016542'),
        pg_temp.answer((select id from bid_a), '00000000-0000-4000-8000-000000026542'),
        pg_temp.answer((select id from bid_a), '00000000-0000-4000-8000-000000036542')],
  array['-', 'accepted', 'not_now'], 'each place''s answer: none, accepted, Not now');
select is(public.wallet_bid_accept_close((select id from bid_a), 'failed') ->> 'code', 'not_accepting',
  'a won bid never fails afterwards');
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000016542') ->> 'code', 'taken',
  'still taken for the others once won');

-- ━━━ Ending ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_b as
  select (pg_temp.send('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-00000000b001', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
update public.wallet_bids set created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute'
 where id = (select id from bid_b);
select is(pg_temp.accept((select id from bid_b), '00000000-0000-4000-8000-000000026542') ->> 'code', 'expired',
  'no place can accept a bid past its 10 minutes');
select is((select status from public.wallet_bids where id = (select id from bid_b)), 'expired', 'and it reads expired');
select is(pg_temp.not_now((select id from bid_b), '00000000-0000-4000-8000-000000036542') ->> 'code', 'expired',
  'nor pass on it');
select is(public.wallet_bid_set_card('00000000-0000-4000-8000-0000000b6542', (select id from bid_b), 'pm_late6542card') ->> 'code', 'not_live',
  'an ended bid takes no new card');

-- ━━━ A card the bank refuses (MESITA-7662) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Guest c sends a Big Bid to places 2 and 3. Place 3 accepts and the card is
-- refused: that Accept does not count, and the bid is open again for place 2.
create temp table bid_c as
  select (pg_temp.send('00000000-0000-4000-8000-0000000c6542', '00000000-0000-4000-8000-00000000c001', 200000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select is((select array[start_bps, floor_bps, decay_bps_per_min] from public.wallet_bids where id = (select id from bid_c)),
  array[4000, 4000, 0], 'a Big Bid carries +40%, fixed');
create temp table won_c as select pg_temp.accept((select id from bid_c), '00000000-0000-4000-8000-000000036542') as r;
select is((select array[r ->> 'bonus_cents', (select application_fee_cents::text from public.wallet_purchases where id = (r ->> 'purchase_id')::uuid)] from won_c),
  array['80000', '10000'], 'accepted: MX$2,000 at +40% is a MX$800 bonus, and Mesita''s 5% is MX$100');
update public.wallet_purchases set status = 'failed', stripe_error = 'card_declined:insufficient_funds'
 where id = ((select r from won_c) ->> 'purchase_id')::uuid;
select is(public.wallet_bid_accept_close((select id from bid_c), 'failed', 'card_declined', ((select r from won_c) ->> 'purchase_id')::uuid),
  jsonb_build_object('ok', true, 'status', 'live'),
  'the bank refuses the card: the bid goes back to live, it does not fail');
select is(
  (select array[status, accepted_place_id::text, accepted_bonus_bps::text, bonus_cents::text, purchase_id::text, failure_code, ended_at::text]
     from public.wallet_bids where id = (select id from bid_c)),
  array['live', null, null, null, null, null, null]::text[], 'with no place, bonus, purchase or failure: nothing was charged');
select is(pg_temp.answer((select id from bid_c), '00000000-0000-4000-8000-000000036542'), 'card_declined',
  'place 3''s answer reads card_declined');
select is(pg_temp.accept((select id from bid_c), '00000000-0000-4000-8000-000000036542') ->> 'code', 'card_declined',
  'the same card is not charged at that place again');
select is((select count(*)::int from public.wallet_purchases
            where consumer_id = '00000000-0000-4000-8000-0000000c6542' and voucher = 'bid' and status <> 'failed'), 0,
  'and no new purchase row opened for it');
create temp table won_c2 as select pg_temp.accept((select id from bid_c), '00000000-0000-4000-8000-000000026542') as r;
select is((select r ->> 'status' from won_c2), 'accepting', 'place 2 can still accept the open bid');
select isnt((select request_id from public.wallet_purchases where id = ((select r from won_c2) ->> 'purchase_id')::uuid),
  (select id from bid_c), 'on a new purchase row under a fresh request');
-- Its charge is refused too, and the cron reads it: no place is left.
update public.wallet_purchases set status = 'failed', stripe_error = 'card_declined:generic_decline'
 where id = ((select r from won_c2) ->> 'purchase_id')::uuid;

-- Guest b's second bid runs out of time with no answer.
create temp table bid_d as
  select (pg_temp.send('00000000-0000-4000-8000-0000000b6542', '00000000-0000-4000-8000-00000000b002', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
update public.wallet_bids set created_at = now() - interval '15 minutes', expires_at = now() - interval '5 minutes'
 where id = (select id from bid_d);

-- Guest a's second bid: place 3 accepts, the card is refused, and only the
-- cron sees it (the place's press never came back).
create temp table bid_f as
  select (pg_temp.send('00000000-0000-4000-8000-0000000a6542', '00000000-0000-4000-8000-00000000a003', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select pg_temp.accept((select id from bid_f), '00000000-0000-4000-8000-000000036542');
update public.wallet_purchases set status = 'failed', stripe_error = 'card_declined:generic_decline'
 where id = (select purchase_id from public.wallet_bids where id = (select id from bid_f));

select is(public.wallet_bids_expire(), jsonb_build_object('expired', 1, 'accepted', 0, 'failed', 1, 'reopened', 1),
  'the cron: a live bid past its time expires; a refused card with a place still to answer reopens the bid; with none left it fails');
select is((select array[status, failure_code] from public.wallet_bids where id = (select id from bid_c)),
  array['failed', 'charge_failed'], 'the bid no place is left for failed, naming why');
select is(
  array[pg_temp.answer((select id from bid_c), '00000000-0000-4000-8000-000000026542'),
        pg_temp.answer((select id from bid_c), '00000000-0000-4000-8000-000000036542')],
  array['card_declined', 'card_declined'], 'both places read card_declined');
select is((select status from public.wallet_bids where id = (select id from bid_d)), 'expired', 'the late bid expired');
select is((select array[status, accepted_place_id::text, purchase_id::text] from public.wallet_bids where id = (select id from bid_f)),
  array['live', null, null]::text[], 'the reopened bid is live again with no place or purchase');
select is(pg_temp.answer((select id from bid_f), '00000000-0000-4000-8000-000000036542'), 'card_declined',
  'and the place whose Accept was refused is out of it');

-- ━━━ Every place says Not now ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table bid_e as
  select (pg_temp.send('00000000-0000-4000-8000-0000000c6542', '00000000-0000-4000-8000-00000000c002', 20000,
    array['00000000-0000-4000-8000-000000026542'::uuid, '00000000-0000-4000-8000-000000036542'::uuid]) ->> 'bid_id')::uuid as id;
select is(pg_temp.not_now((select id from bid_e), '00000000-0000-4000-8000-000000026542') ->> 'bid_status', 'live',
  'one of two places passes: still live');
select is(pg_temp.not_now((select id from bid_e), '00000000-0000-4000-8000-000000036542'),
  jsonb_build_object('ok', true, 'status', 'not_now', 'bid_status', 'expired'),
  'the last place passes: the bid ends at once, the guest does not wait out the clock');
select is((select array[status, failure_code, (ended_at is not null)::text] from public.wallet_bids where id = (select id from bid_e)),
  array['expired', 'no_place_left', 'true'], 'it reads expired, no place left');
select is((select count(*)::int from public.wallet_purchases
            where consumer_id = '00000000-0000-4000-8000-0000000c6542' and voucher = 'bid' and status <> 'failed'), 0,
  'and nothing was charged');

-- ━━━ The guest cancels ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000c6542', (select id from bid_f)) ->> 'code', 'not_found',
  'nobody else can cancel a guest''s bid');
select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000a6542', (select id from bid_f)) ->> 'status', 'cancelled',
  'a guest cancels their own live bid while they wait');
select is(pg_temp.accept((select id from bid_f), '00000000-0000-4000-8000-000000026542') ->> 'code', 'cancelled',
  'and no place can accept it afterwards');

select ok(
  (select active from cron.job where jobname = 'expire-bids' and schedule = '* * * * *'
      and command like '%public.wallet_bids_expire()%'),
  'the expire-bids job runs every minute');

select * from finish();
rollback;
