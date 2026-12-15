-- MESITA-5644 — a dispute hold always covers the disputed credit. The held
-- amount is worked out by wallet_balance at read time: min(the face value
-- still standing of the disputed purchases, available + pending), so nothing
-- that happens after the dispute opened can leave it too small or too large:
--   1. an accepted bill held the credit when the dispute opened, then the
--      bill is cancelled;
--   2. the credit was out as a gift when the dispute opened, then the gift
--      is taken back;
--   3. charge.refunded reverses part of the purchase during the hold;
--   4. the purchase's bonus is still pending when the dispute opens;
--   5. a lost dispute's reversal ran and the end of the hold did not.
-- The cases of MESITA-5578 stay in wallet_dispute_hold.test.sql and
-- wallet_dispute_hold_concurrent.test.sql, unchanged.

begin;

create extension if not exists pgtap with schema public;

select plan(36);

-- Guest n, and purchase k of guest n.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '5644')::uuid; $$;
create function pg_temp.buy_id(p_n integer, p_k integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000c' || p_n::text || p_k::text || '05644')::uuid; $$;
-- How a guest stands at the place: available|pending|held|spendable.
create function pg_temp.stands(p_n integer, p_now timestamptz default now()) returns text language sql as $$
  select concat_ws('|', b.available_cents, b.pending_cents, b.held_cents, b.spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015644', 'mxn', false, p_now) b; $$;
-- The credit a bill of p_bill could take from the guest's balance right now.
create function pg_temp.can_spend(p_n integer, p_bill integer) returns integer language sql as $$
  select (public.pay_bill_quote(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015644', 'mxn', false, p_bill, 0) ->> 'credit_cents')::integer; $$;
-- A paid MX$200 voucher with its MX$20 bonus; the bonus lands at p_bonus_at.
create function pg_temp.buy(p_n integer, p_k integer, p_bonus_at timestamptz default now() - interval '1 minute')
returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (pg_temp.buy_id(p_n, p_k), pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015644', 20000, 'mxn', 'open',
          'acct_test_5644', 'voucher_200', 2000, 1000, 'cs_test_5644_' || p_n || '_' || p_k);
  perform public.wallet_credit_purchase(pg_temp.buy_id(p_n, p_k), 'pi_test_5644_' || p_n || '_' || p_k,
                                        now() - interval '1 minute', p_bonus_at);
end $$;
create function pg_temp.dispute(p_n integer, p_k integer) returns jsonb language sql as $$
  select public.wallet_dispute_hold_open('dp_5644_' || p_n || '_' || p_k, 'pi_test_5644_' || p_n || '_' || p_k); $$;
create function pg_temp.dispute_closes(p_n integer, p_k integer, p_outcome text) returns jsonb language sql as $$
  select public.wallet_dispute_hold_close('dp_5644_' || p_n || '_' || p_k, 'pi_test_5644_' || p_n || '_' || p_k, p_outcome); $$;
-- A sent credits-only bill for the guest.
create function pg_temp.sent(p_n integer, p_bill integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr5644-' || p_n), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000015644', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000015644', 0, p_bill, 500, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015644', 'mesita-5644-probe', 'active', 'generating', 'MXN', 'Hold Covers Probe');
update public.place_google set google_name = 'Hold Covers Probe' where place_id = '00000000-0000-4000-8000-000000015644';
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 6) g;
insert into public.consumers (id, first_name) select pg_temp.guest(g), 'Guest' from generate_series(1, 6) g on conflict do nothing;

create temp table s (k text primary key, id uuid, r jsonb);

-- ━━━ Shape and access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select confrelid::regclass::text || ':' || convalidated::text || ':' || confdeltype::text
     from pg_constraint
    where conrelid = 'public.wallet_dispute_holds'::regclass and contype = 'f'
      and conkey = array[(select attnum from pg_attribute
                           where attrelid = 'public.wallet_dispute_holds'::regclass and attname = 'place_id')]),
  'places:true:r', 'wallet_dispute_holds.place_id references places, validated, on delete restrict');
select ok(
  not has_function_privilege('anon', 'public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_dispute_claims(uuid, boolean, timestamptz, uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_dispute_held(uuid, uuid, text, boolean, timestamptz)', 'EXECUTE'),
  'the two reads behind the hold are service-role only');

-- ━━━ 1. An accepted bill held the credit; the bill is then cancelled ━━━━━━━

do $$ begin perform pg_temp.buy(1, 1); end $$;
select throws_ok(
  $$ insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, amount_cents)
     select 'dp_5644_nowhere', id, consumer_id, '00000000-0000-4000-8000-0000000f5644', currency, 0
       from public.wallet_purchases where id = pg_temp.buy_id(1, 1) $$,
  '23503', null, 'a hold at a place that does not exist is refused');
insert into s (k, id) select 'bill', pg_temp.sent(1, 22000);
select is(
  (select public.pay_bill_accept(id, pg_temp.guest(1), 1, repeat(md5('tok' || id::text), 2)) ->> 'outcome' from s where k = 'bill'),
  'accepted', 'the guest accepts a MX$220 bill: it holds all of the credit');
select is(pg_temp.stands(1), '22000|0|22000|0', 'the bill holds MX$220');
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'held_cents') || ':' || (r ->> 'face_cents') from pg_temp.dispute(1, 1) r),
  'held:0:22000', 'the dispute opens: nothing is left for it to add, the bill holds it all');
select is(pg_temp.stands(1), '22000|0|22000|0', 'bill and dispute together hold MX$220 once, never MX$440');
select is(
  (select public.pay_bill_end(id, 'guest', null, pg_temp.guest(1)) ->> 'outcome' from s where k = 'bill'),
  'ended', 'the guest cancels the bill');
select is(pg_temp.stands(1), '22000|0|22000|0', 'the bill let go and the dispute still holds all MX$220');
select is(pg_temp.can_spend(1, 10000), 0, 'the disputed credit cannot pay a bill');
select is(
  (select held_cents || ':' || spendable_cents from public.wallet_balances(pg_temp.guest(1), false)
    where place_id = '00000000-0000-4000-8000-000000015644'),
  '22000:0', 'the all-places read says the same');
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'freed_cents') from pg_temp.dispute_closes(1, 1, 'released') r),
  'released:22000', 'won: the close frees what the dispute holds now, not what it held when it opened');
select is(pg_temp.stands(1), '22000|0|0|22000', 'and the credit is spendable again');

-- ━━━ 2. The credit was out as a gift; the gift is then taken back ━━━━━━━━━━

do $$ begin perform pg_temp.buy(2, 1); end $$;
-- Old enough to be out of the gift dispute window (MESITA-6195): a fresh
-- purchase cannot be gifted.
update public.wallet_purchases set paid_at = now() - interval '200 days' where id = pg_temp.buy_id(2, 1);
insert into s (k, r) select 'gift', public.wallet_send_credit(pg_temp.guest(2), '00000000-0000-4000-8000-000000015644', 22000, 'mxn', false,
                                                              '00000000-0000-4000-8000-0000000a5644', repeat('a', 64));
select is(pg_temp.stands(2), '0|0|0|0', 'the guest sent all MX$220 as a gift link');
select is(pg_temp.dispute(2, 1) ->> 'held_cents', '0', 'the dispute opens on an empty balance');
select is(
  (select public.wallet_take_back_gift((r ->> 'gift_id')::uuid, pg_temp.guest(2)) ->> 'outcome' from s where k = 'gift'),
  'taken_back', 'the guest takes the gift back');
select is(pg_temp.stands(2), '22000|0|22000|0', 'the credit that came back is held: none of it can be spent');

-- ━━━ 3. charge.refunded during an open hold ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(3, 1); end $$;
do $$ begin perform pg_temp.buy(3, 2); end $$;
select is(pg_temp.dispute(3, 1) ->> 'held_cents', '22000', 'with MX$440 at the place, the dispute holds one purchase''s MX$220');
select is(
  public.wallet_refund_purchase(pg_temp.buy_id(3, 1), 10000) ->> 'reversed_cents',
  '11000', 'half the disputed purchase is refunded: the reversal takes MX$110 of the held credit');
select is(pg_temp.stands(3), '33000|0|11000|22000',
  'the hold is what is left of the purchase (MX$110): the refunded half is not held twice, the other purchase is whole');
select is(
  public.wallet_dispute_held(pg_temp.guest(3), '00000000-0000-4000-8000-000000015644', 'mxn', false),
  11000, 'the hold and the balance agree');
select is(pg_temp.can_spend(3, 40000), 22000, 'a bill takes the other purchase''s MX$220 and none of the disputed MX$110');
select is(
  public.wallet_refund_purchase(pg_temp.buy_id(3, 1), 20000) ->> 'reversed_cents',
  '11000', 'the rest of the disputed purchase is refunded');
select is(pg_temp.stands(3), '22000|0|0|22000', 'nothing of it is left, so nothing is held: the other MX$220 is spendable');

-- The same on a guest whose only credit is the disputed purchase.
do $$ begin perform pg_temp.buy(4, 1); end $$;
select is(pg_temp.dispute(4, 1) ->> 'held_cents', '22000', 'a dispute holds the guest''s only purchase');
select is(
  public.wallet_refund_purchase(pg_temp.buy_id(4, 1), 10000) ->> 'reversed_cents',
  '11000', 'half of it is refunded during the hold');
select is(pg_temp.stands(4), '11000|0|11000|0', 'what is left is held, all of it: nothing disputed is spendable');

-- ━━━ 4. The bonus is still pending when the dispute opens ━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(5, 1); end $$;
do $$ begin perform pg_temp.buy(5, 2, now() + interval '3 hours'); end $$;
select is(pg_temp.stands(5), '42000|2000|0|42000', 'MX$220 unrelated, MX$200 just paid, its MX$20 bonus pending');
select is(
  (select (r ->> 'held_cents') || ':' || (r ->> 'face_cents') from pg_temp.dispute(5, 2) r),
  '22000:22000', 'the dispute on the new purchase covers its face value: MX$200 now and the MX$20 to come');
select is(pg_temp.stands(5), '42000|2000|20000|22000',
  'the pending bonus is not counted against available credit: the unrelated MX$220 stays spendable');
select is(pg_temp.can_spend(5, 30000), 22000, 'a bill takes the unrelated MX$220, no more');
select is(pg_temp.stands(5, now() + interval '4 hours'), '44000|0|22000|22000',
  'the bonus lands held: MX$220 held, the unrelated MX$220 still spendable');

-- ━━━ 5. Lost: the reversal ran, the end of the hold did not ━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(6, 1); end $$;
do $$ begin perform pg_temp.buy(6, 2); end $$;
select is(pg_temp.dispute(6, 1) ->> 'held_cents', '22000', 'a dispute holds MX$220 of MX$440');
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'reversed_cents')
     from public.wallet_refund_purchase(pg_temp.buy_id(6, 1), 20000, 'dispute_lost') r),
  'applied:22000', 'lost: the reversal takes the held credit');
select is(
  (select status from public.wallet_dispute_holds where stripe_dispute_id = 'dp_5644_6_1') || ' ' || pg_temp.stands(6),
  'held 22000|0|0|22000',
  'the hold row was never ended, and it freezes nothing: the other MX$220 is spendable');
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'freed_cents') from pg_temp.dispute_closes(6, 1, 'ended') r)
    || ' ' || pg_temp.stands(6),
  'ended:0 22000|0|0|22000', 'the webhook''s retry ends the hold: nothing moves, no hold outlives its dispute');

select * from finish();

rollback;
