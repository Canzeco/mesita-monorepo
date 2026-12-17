-- MESITA-7247 — one guest holds at most 10 Big vouchers of credit at a place.
--
-- What a failure here would cost: one guest filling a place's whole credit
-- line, by buying, by being gifted, or by both at once.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a7247'), ('00000000-0000-4000-8000-0000000b7247');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a7247'), ('00000000-0000-4000-8000-0000000b7247');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017247', 'mesita-7247-one', 'active', 'generating', 'MXN', 'Limit Probe'),
  ('00000000-0000-4000-8000-000000027247', 'mesita-7247-two', 'active', 'generating', 'MXN', 'Limit Probe Two');

create function pg_temp.hold(p_consumer uuid, p_place uuid, p_cents integer, p_status text default 'paid') returns void language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (v, p_consumer, p_place, p_cents, 'mxn', 'open', 'acct_test_7247', 'voucher_5000', 0, 0, 'cs_' || v);
  if p_status = 'paid' then
    perform public.wallet_credit_purchase(v, 'pi_' || v, now() - interval '1 minute', now() - interval '1 minute');
  end if;
end $$;
create function pg_temp.room(p_consumer uuid, p_place uuid) returns bigint language sql as $$
  select limit_cents - held_cents from public.guest_credit_room(p_consumer, p_place, 'mxn', false) $$;
create function pg_temp.gift(p_cents integer, p_hash text) returns jsonb language sql as $$
  select public.wallet_send_credit('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000017247', p_cents, 'mxn', false, gen_random_uuid(), p_hash) $$;

select ok(not has_function_privilege('authenticated', 'public.guest_credit_room(uuid, uuid, text, boolean)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.guest_credit_room(uuid, uuid, text, boolean)', 'EXECUTE'), 'only the server reads a guest''s room');
select is(public.guest_credit_limit('mxn'),
  (select 10 * ((voucher_prices_cents -> 'mxn' ->> 'voucher_5000')::bigint * (10000 + big_bonus_bps) / 10000) from public.cashback_defaults), '10 Big vouchers with their bonus');
select is(public.guest_credit_limit('eur'), null::bigint, 'no limit is known for a currency with no prices');

-- ━━━ What counts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.hold('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000017247', 500000);
select is(pg_temp.room('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000017247'), public.guest_credit_limit('mxn') - 500000, 'credit held counts');
create temp table sent as select pg_temp.gift(100000, repeat('a', 64)) as r;
select is(pg_temp.room('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000017247'), public.guest_credit_limit('mxn') - 500000,
  'a gift nobody took still counts for its sender');
select is(pg_temp.room('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000027247'), public.guest_credit_limit('mxn'), 'each place is apart');

-- ━━━ A gift past the limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- B is being charged for a purchase that leaves MX$999.99 of room.
select pg_temp.hold('00000000-0000-4000-8000-0000000b7247', '00000000-0000-4000-8000-000000017247', (public.guest_credit_limit('mxn') - 99999)::integer, 'open');
select is(public.wallet_claim_gift(repeat('a', 64), '00000000-0000-4000-8000-0000000b7247', false) ->> 'code', 'guest_cap', 'one cent over is refused, a purchase being paid counted');
select is((select status from public.wallet_gifts where id = (select (r ->> 'gift_id')::uuid from sent)), 'open', 'the gift stays open');
select is((select count(*)::int from public.wallet_entries where consumer_id = '00000000-0000-4000-8000-0000000b7247'), 0, 'and nothing was credited');
update public.wallet_purchases set amount_cents = amount_cents - 1 where consumer_id = '00000000-0000-4000-8000-0000000b7247';
select is(public.wallet_claim_gift(repeat('a', 64), '00000000-0000-4000-8000-0000000b7247', false) ->> 'outcome', 'claimed', 'exactly the limit is taken');

-- ━━━ A purchase past the limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_credit_limit(p_place_id uuid, p_livemode boolean) returns bigint language sql stable as $$ select 99999999::bigint $$;
create function pg_temp.buy(p_cents integer) returns jsonb language sql as $$
  select public.wallet_open_purchase(jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a7247', 'place_id', '00000000-0000-4000-8000-000000017247',
    'amount_cents', p_cents, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7247', 'voucher', 'voucher_5000', 'bonus_cents', 0,
    'application_fee_cents', 0, 'request_id', gen_random_uuid()), '[]'::jsonb, null) $$;
-- A gave MX$1,000 away: MX$4,000 held.
select is(pg_temp.buy((public.guest_credit_limit('mxn') - 400000 + 1)::integer) ->> 'code', 'guest_cap', 'a purchase one cent over is refused');
select is(pg_temp.buy((public.guest_credit_limit('mxn') - 400000)::integer) ->> 'ok', 'true', 'exactly the limit opens');
select is(pg_temp.room('00000000-0000-4000-8000-0000000a7247', '00000000-0000-4000-8000-000000017247'), 0::bigint, 'and uses it up before it is paid');

select * from finish();
rollback;
