-- MESITA-7160 — every row of a place's Activity names the Commerce account and
-- the Stripe account it happened on. The place ends account 1, opens account 2
-- and changes its Stripe account, and every earlier row keeps answering
-- account 1 and its Stripe account. Payouts: the owner keeps reading their
-- earlier Stripe account's; a new owner never reads a former owner's.

begin;

create extension if not exists pgtap with schema public;

select plan(19);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7160'), ('00000000-0000-4000-8000-0000000b7160'),
  ('00000000-0000-4000-8000-0000000c7160'), ('00000000-0000-4000-8000-0000000d7160');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7160'), ('00000000-0000-4000-8000-0000000b7160'),
  ('00000000-0000-4000-8000-0000000c7160') on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  ('00000000-0000-4000-8000-000000017160', 'mesita-7160-one', 'active', 'generating', 'MXN', 'Activity Probe', 'OPERATIONAL'),
  ('00000000-0000-4000-8000-000000027160', 'mesita-7160-two', 'active', 'generating', 'MXN', 'Activity Probe Two', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000017160', '00000000-0000-4000-8000-0000000a7160', 'owner', 'review');

create function pg_temp.p1() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000017160'::uuid; $$;
create function pg_temp.p2() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000027160'::uuid; $$;
create function pg_temp.guest() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000c7160'::uuid; $$;
create function pg_temp.id(p_n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '7160')::uuid; $$;

-- A bill the guest cancelled, a cash bill with its payment row, a card bill, a
-- voucher, a gift and a bid that expired, all at one moment. Ids n0 to n6.
create function pg_temp.night(p_n integer, p_at timestamptz, p_stripe text) returns void language plpgsql as $$
begin
  insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                                staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents,
                                held_at, paid_at, ended_by, created_at) values
    (pg_temp.id(p_n), pg_temp.guest(), pg_temp.p1(), false, 'mxn', 'cancelled', 1, 15000, 0, '{}'::jsonb,
     repeat('d', 64), p_at, p_at, null, null, null, null, null, null, 'guest', p_at),
    (pg_temp.id(p_n + 1), pg_temp.guest(), pg_temp.p1(), false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb,
     repeat('d', 64), p_at, p_at, 'cash', 0, 15000, 0, p_at, p_at, null, p_at),
    (pg_temp.id(p_n + 2), pg_temp.guest(), pg_temp.p1(), false, 'mxn', 'paid', 1, 15000, 0, '{}'::jsonb,
     repeat('d', 64), p_at, p_at, 'card', 0, 0, 15000, p_at, p_at, null, p_at);
  insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, card_cents, outside_cents, tip_cents, currency,
                                      status, stripe_account_id, paid_at, bill_id, created_at) values
    (pg_temp.id(p_n + 1), pg_temp.guest(), pg_temp.p1(), 15000, 0, 15000, 0, 'mxn', 'paid', null, p_at, pg_temp.id(p_n + 1), p_at),
    (pg_temp.id(p_n + 2), pg_temp.guest(), pg_temp.p1(), 15000, 15000, 0, 0, 'mxn', 'paid', p_stripe, p_at, pg_temp.id(p_n + 2), p_at);
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, paid_at, created_at)
  values (pg_temp.id(p_n + 3), pg_temp.guest(), pg_temp.p1(), 20000, 'mxn', 'paid', p_stripe, 'voucher_200', 2000, 0, p_at, p_at);
  insert into public.wallet_entries (id, consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, created_at)
  values (pg_temp.id(p_n + 4), pg_temp.guest(), pg_temp.p1(), 'voucher', 20000, 'mxn', pg_temp.id(p_n + 3), false, p_at, p_at);
  insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id, created_at)
  values (pg_temp.id(p_n + 5), pg_temp.guest(), pg_temp.p1(), 1000, 'mxn', false, repeat(to_hex(p_n % 16), 64), gen_random_uuid(), p_at);
  insert into public.wallet_bids (id, consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps,
                                  decay_bps_per_min, expires_at, card_pm_id, status, ended_at, created_at)
  values (pg_temp.id(p_n + 6), pg_temp.guest(), gen_random_uuid(), false, 'mxn', 20000, 5000, 2000, 200,
          p_at, 'pm_test7160', 'expired', p_at, p_at);
  insert into public.wallet_bid_places (bid_id, place_id) values
    (pg_temp.id(p_n + 6), pg_temp.p1()), (pg_temp.id(p_n + 6), pg_temp.p2());
end $$;

-- What each row of a night answers, "number:stripe", one per list row.
create function pg_temp.answers(p_n integer) returns text language sql as $$
  select string_agg(coalesce(a.r -> 'rows' -> k.id::text ->> 'number', '-') || ':'
                    || coalesce(a.r -> 'rows' -> k.id::text ->> 'stripe_account_id', '-'), ' ' order by k.n)
    from (values (1, 'visits', pg_temp.id(p_n)), (2, 'visits', pg_temp.id(p_n + 1)), (3, 'visits', pg_temp.id(p_n + 2)),
                 (4, 'payments', pg_temp.id(p_n + 2)), (5, 'vouchers', pg_temp.id(p_n + 3)), (6, 'credits', pg_temp.id(p_n + 4)),
                 (7, 'gifts', pg_temp.id(p_n + 5)), (8, 'bids', pg_temp.id(p_n + 6))) k(n, kind, id)
    cross join lateral (select public.place_activity_accounts(pg_temp.p1(), k.kind, array[k.id]) as r) a; $$;
-- The place's payout accounts, "stripe=commerce numbers", in their order.
create function pg_temp.payouts() returns text language sql as $$
  select coalesce(string_agg(s.v ->> 'stripe_account_id' || '='
           || (select string_agg(c ->> 'number', ',') from jsonb_array_elements(s.v -> 'commerce') c), ' ' order by s.n), 'none')
    from jsonb_array_elements(public.place_payout_accounts(pg_temp.p1(), false) -> 'stripe') with ordinality s(v, n); $$;
create function pg_temp.hand_to(p_new uuid) returns void language plpgsql as $$
begin
  update public.place_members set revoked_at = now() where place_id = pg_temp.p1() and role = 'owner' and revoked_at is null;
  insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.p1(), p_new, 'owner', 'review');
end $$;

select ok(
  not has_function_privilege('anon', 'public.place_activity_accounts(uuid, text, uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.place_activity_accounts(uuid, text, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.place_payout_accounts(uuid, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_payout_accounts(uuid, boolean)', 'execute'),
  'both readers are service-role only');

-- ━━━ One account ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.commerce_accounts (place_id, number, opened_at) values (pg_temp.p1(), 1, now() - interval '40 days');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled, created_at)
values (pg_temp.p1(), 'acct_test_7160a', false, true, now() - interval '40 days');
select pg_temp.night(10, now() - interval '30 days', 'acct_test_7160a');
-- A bill from before the place ever had either account.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, ended_by, created_at)
values (pg_temp.id(90), pg_temp.guest(), pg_temp.p1(), false, 'mxn', 'cancelled', 1, 15000, 0, '{}'::jsonb,
        repeat('d', 64), now(), now(), 'guest', now() - interval '50 days');

select is(pg_temp.answers(10), rtrim(repeat('1:acct_test_7160a ', 8)), 'every kind of row names account 1 and its Stripe account');
select is(public.place_activity_accounts(pg_temp.p1(), 'visits', array[pg_temp.id(90)]), '{"count": 1, "rows": {}}'::jsonb,
  'a bill older than both accounts names none, and the place has had one');
select is(public.place_activity_accounts(pg_temp.p2(), 'vouchers', array[pg_temp.id(13)]), '{"count": 0, "rows": {}}'::jsonb,
  'a place never reads another place''s row');
select is(public.place_activity_accounts(pg_temp.p2(), 'bids', array[pg_temp.id(16)]) -> 'rows', '{}'::jsonb,
  'nor, for a bid sent to both, the other place''s accounts');
select throws_like($$ select public.place_activity_accounts(pg_temp.p1(), 'views', '{}') $$, '%kind must be%', 'an unknown list is refused');
select is(pg_temp.payouts(), 'acct_test_7160a=1', 'one Stripe account to read payouts on');

-- ━━━ Account 1 ends, account 2 opens ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table money_before as
  select 'bill' as t, to_jsonb(b) as j from public.pay_bills b where place_id = pg_temp.p1()
  union all select 'payment', to_jsonb(p) from public.wallet_payments p where place_id = pg_temp.p1()
  union all select 'purchase', to_jsonb(v) from public.wallet_purchases v where place_id = pg_temp.p1()
  union all select 'gift', to_jsonb(g) from public.wallet_gifts g where place_id = pg_temp.p1();
update public.commerce_accounts
   set status = 'settled', terminated_at = now() - interval '10 days', terminated_by = '00000000-0000-4000-8000-0000000a7160',
       terminated_role = 'owner', livemode = false, owed_cents = 0, owed_currency = 'mxn', settled_at = now() - interval '10 days'
 where place_id = pg_temp.p1() and number = 1;
select is(pg_temp.answers(10), rtrim(repeat('1:acct_test_7160a ', 8)), 'terminated, every row stays, under its own account');
select is(public.commerce_account_open(pg_temp.p1(), '00000000-0000-4000-8000-0000000d7160', 'reopened') ->> 'number', '2',
  'staff open account 2');
select is((select owner_confirmed::text || '|' || (payout_owner_id = '00000000-0000-4000-8000-0000000a7160')::text
             from public.place_payment_accounts where place_id = pg_temp.p1()), 'false|true',
  'Stripe waits for the owner again, and the payouts are still theirs');
select is(pg_temp.payouts(), 'acct_test_7160a=1', 'so they still read them, under account 1');

-- The owner connects another Stripe account instead, as a promotion writes it.
update public.place_payment_accounts
   set stripe_account_id = 'acct_test_7160b', owner_id = '00000000-0000-4000-8000-0000000a7160', created_at = now()
 where place_id = pg_temp.p1();
select is((select owner_id from public.place_payment_accounts_other where stripe_account_id = 'acct_test_7160a'),
  '00000000-0000-4000-8000-0000000a7160'::uuid, 'the replaced account is kept under its real owner, never the nil id');
select pg_temp.night(20, now(), 'acct_test_7160b');
select is(pg_temp.answers(20), rtrim(repeat('2:acct_test_7160b ', 8)), 'new rows name account 2 and the new Stripe account');
select is(pg_temp.answers(10), rtrim(repeat('1:acct_test_7160a ', 8)), 'and the old ones still name account 1 and the old one');
select is((public.place_activity_accounts(pg_temp.p1(), 'visits', array[pg_temp.id(10)]) ->> 'count')::int, 2,
  'the place has had two');
select is_empty(
  $$ select * from money_before except
     (select 'bill' as t, to_jsonb(b) as j from public.pay_bills b
      union all select 'payment', to_jsonb(p) from public.wallet_payments p
      union all select 'purchase', to_jsonb(v) from public.wallet_purchases v
      union all select 'gift', to_jsonb(g) from public.wallet_gifts g) $$,
  'no money row moved, changed or went away');
select is(pg_temp.payouts(), 'acct_test_7160b=2 acct_test_7160a=1', 'payouts read on both, the current one first');

-- ━━━ A new owner ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.hand_to('00000000-0000-4000-8000-0000000b7160');
select is(pg_temp.payouts(), 'none', 'a new owner reads none of the former owner''s payouts');
select public.place_payment_account_confirm(pg_temp.p1(), '00000000-0000-4000-8000-0000000b7160', false);
select is(pg_temp.payouts(), 'acct_test_7160b=2', 'and once they keep the connected account, only that one''s');

select * from finish();
rollback;
