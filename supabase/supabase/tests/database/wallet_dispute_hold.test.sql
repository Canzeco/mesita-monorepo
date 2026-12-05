-- MESITA-5578 — while a voucher purchase is disputed, the guest's credit at
-- that place is held up to the purchase's face value (price plus bonus).
-- A balance hold, never lot tracking: one row per dispute, an amount and a
-- status. wallet_dispute_hold_open writes it, wallet_dispute_hold_close
-- releases it (won) or ends it (lost, after the refund RPC's reversal);
-- wallet_balance and wallet_balances count it in held_cents.
--
-- The race with a Pay Bill spend is wallet_dispute_hold_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(34);

-- Guest n, and purchase k of guest n.
create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '5578')::uuid; $$;
create function pg_temp.buy_id(p_n integer, p_k integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000c' || p_n::text || p_k::text || '05578')::uuid; $$;
-- How a guest stands at the place: available|pending|held|spendable.
create function pg_temp.stands(p_n integer) returns text language sql as $$
  select concat_ws('|', b.available_cents, b.pending_cents, b.held_cents, b.spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015578', 'mxn', false) b; $$;
-- The credit a bill of p_bill could take from the guest's balance right now.
create function pg_temp.can_spend(p_n integer, p_bill integer) returns integer language sql as $$
  select (public.pay_bill_quote(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015578', 'mxn', false, p_bill, 0) ->> 'credit_cents')::integer; $$;
-- A paid MX$200 voucher with its MX$20 bonus, all of it available.
create function pg_temp.buy(p_n integer, p_k integer) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (pg_temp.buy_id(p_n, p_k), pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015578', 20000, 'mxn', 'open',
          'acct_test_5578', 'voucher_200', 2000, 1000, 'cs_test_5578_' || p_n || '_' || p_k);
  perform public.wallet_credit_purchase(pg_temp.buy_id(p_n, p_k), 'pi_test_5578_' || p_n || '_' || p_k,
                                        now() - interval '1 minute', now() - interval '1 minute');
end $$;

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015578', 'mesita-5578-probe', 'active', 'generating', 'MXN', 'Hold Probe');
update public.place_google set google_name = 'Hold Probe' where place_id = '00000000-0000-4000-8000-000000015578';
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 6) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 6) g on conflict do nothing;

-- ━━━ Shape and access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'public.wallet_dispute_holds'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wallet_dispute_holds')
    and not has_table_privilege('anon', 'public.wallet_dispute_holds', 'SELECT')
    and not has_table_privilege('authenticated', 'public.wallet_dispute_holds', 'SELECT')
    and not has_table_privilege('authenticated', 'public.wallet_dispute_holds', 'INSERT'),
  'wallet_dispute_holds is EF-only (RLS on, no policy, nothing for a client role)'
);
select ok(
  not has_function_privilege('anon', 'public.wallet_dispute_hold_open(text, text, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_dispute_hold_open(text, text, timestamptz)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_dispute_hold_close(text, text, text, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_dispute_hold_close(text, text, text, timestamptz)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_dispute_hold_open(text, text, timestamptz)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.wallet_dispute_hold_close(text, text, text, timestamptz)', 'EXECUTE'),
  'the two hold RPCs are service-role only'
);
select ok(
  not has_function_privilege('anon', 'public.wallet_balance(uuid, uuid, text, boolean, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_balances(uuid, boolean, timestamptz)', 'EXECUTE')
    and (select bool_and(prosecdef) from pg_proc
          where pronamespace = 'public'::regnamespace and proname in ('wallet_balance', 'wallet_balances')),
  'the balance reads keep their grants and still run as security definer'
);

-- ━━━ Guest 1: the dispute holds the whole purchase; won gives it back ━━━━━━━

do $$ begin perform pg_temp.buy(1, 1); end $$;
select is(pg_temp.stands(1), '22000|0|0|22000', 'before the dispute: MX$220 to spend');

select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'held_cents') || ':' || (r ->> 'face_cents')
     from public.wallet_dispute_hold_open('dp_5578_1', 'pi_test_5578_1_1') r),
  'held:22000:22000', 'the dispute holds the face value: price plus bonus');
select is(pg_temp.stands(1), '22000|0|22000|0', 'the credit is still the guest''s, and none of it can be spent');
select is(pg_temp.can_spend(1, 10000), 0, 'a bill takes no credit while it is held');

select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'held_cents') from public.wallet_dispute_hold_open('dp_5578_1', 'pi_test_5578_1_1') r),
  'already:22000', 'the same dispute again answers what the first call wrote');
select is(
  (select count(*)::integer || ':' || sum(amount_cents)::integer from public.wallet_dispute_holds where stripe_dispute_id = 'dp_5578_1'),
  '1:22000', 'and there is still one hold row');

select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'freed_cents') from public.wallet_dispute_hold_close('dp_5578_1', 'pi_test_5578_1_1', 'released') r),
  'released:22000', 'a won dispute releases the hold');
select is(pg_temp.stands(1), '22000|0|0|22000', 'and the balance reads as before the dispute');
select is(
  public.wallet_dispute_hold_close('dp_5578_1', 'pi_test_5578_1_1', 'released') ->> 'outcome',
  'already', 'the same close again changes nothing');
select is(
  public.wallet_dispute_hold_close('dp_5578_1', 'pi_test_5578_1_1', 'ended') ->> 'status',
  'released', 'a closed hold stays as it closed');

-- ━━━ Guest 2: other credit stays spendable; lost ends the hold ━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(2, 1); end $$;
do $$ begin perform pg_temp.buy(2, 2); end $$;
select is(
  public.wallet_dispute_hold_open('dp_5578_2', 'pi_test_5578_2_1') ->> 'held_cents',
  '22000', 'with MX$440 at the place, a dispute on one MX$220 purchase holds MX$220');
select is(pg_temp.stands(2), '44000|0|22000|22000', 'the guest cannot spend the held part');
select is(pg_temp.can_spend(2, 30000), 22000, 'and can spend the rest: a MX$300 bill takes MX$220 of credit');
select is(
  (select held_cents || ':' || spendable_cents from public.wallet_balances(pg_temp.guest(2), false)
    where place_id = '00000000-0000-4000-8000-000000015578'),
  '22000:22000', 'the all-places read says the same');

-- Lost: the existing reversal, then the hold ends.
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'reversed_cents') || ':' || (r ->> 'uncovered_cents')
     from public.wallet_refund_purchase(pg_temp.buy_id(2, 1), 20000, 'dispute_lost') r),
  'applied:22000:0', 'a lost dispute''s reversal takes the held credit: the hold never blocks it');
select is(
  public.wallet_dispute_hold_close('dp_5578_2', 'pi_test_5578_2_1', 'ended') ->> 'outcome',
  'ended', 'and the hold ends with it');
select is(pg_temp.stands(2), '22000|0|0|22000', 'the guest lost the face value once: the other MX$220 is whole and spendable');
select is(
  public.wallet_refund_purchase(pg_temp.buy_id(2, 1), 20000, 'dispute_lost') ->> 'outcome',
  'already_applied', 'the reversal runs once');
select is(
  (select coalesce(-sum(e.amount_cents), 0)::integer from public.wallet_entries e
    where e.purchase_id = pg_temp.buy_id(2, 1) and e.kind = 'reversal')
  + (select coalesce(sum(amount_cents), 0)::integer from public.wallet_dispute_holds
      where purchase_id = pg_temp.buy_id(2, 1) and status = 'held'),
  22000, 'hold plus reversal took the face value, never more');

-- ━━━ Guest 3: the face value still standing, after a partial refund ━━━━━━━━

do $$ begin perform pg_temp.buy(3, 1); end $$;
select is(
  public.wallet_refund_purchase(pg_temp.buy_id(3, 1), 10000) ->> 'reversed_cents',
  '11000', 'half the purchase was refunded before the dispute');
select is(
  (select (r ->> 'held_cents') || ':' || (r ->> 'face_cents') from public.wallet_dispute_hold_open('dp_5578_3', 'pi_test_5578_3_1') r),
  '11000:11000', 'the dispute holds only what is left of the purchase');

-- ━━━ Guest 4: every hold stands on its own credit ━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(4, 1); end $$;
do $$ begin perform pg_temp.buy(4, 2); end $$;
select is(public.wallet_dispute_hold_open('dp_5578_4a', 'pi_test_5578_4_1') ->> 'held_cents', '22000', 'the first dispute holds MX$220');
select is(public.wallet_dispute_hold_open('dp_5578_4b', 'pi_test_5578_4_2') ->> 'held_cents', '22000', 'a dispute on the second purchase holds the other MX$220');
select is(public.wallet_dispute_hold_open('dp_5578_4c', 'pi_test_5578_4_1') ->> 'held_cents', '0',
  'a third dispute finds nothing that is not already held: holds never add up past the balance');
select is(pg_temp.stands(4), '44000|0|44000|0', 'all of it is held, none of it twice');

-- ━━━ Guest 5: Stripe does not order its events ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $$ begin perform pg_temp.buy(5, 1); end $$;
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'freed_cents') from public.wallet_dispute_hold_close('dp_5578_5', 'pi_test_5578_5_1', 'released') r),
  'released:0', 'a close that arrives before its open is recorded');
select is(
  (select (r ->> 'outcome') || ':' || (r ->> 'status') || ':' || (r ->> 'held_cents')
     from public.wallet_dispute_hold_open('dp_5578_5', 'pi_test_5578_5_1') r),
  'already:released:0', 'so the late open holds nothing');
select is(pg_temp.stands(5), '22000|0|0|22000', 'and no credit is left frozen by a dispute that is over');

-- ━━━ Guest 6: a basket is one charge, one dispute, one hold ━━━━━━━━━━━━━━━━

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, request_id)
values (pg_temp.buy_id(6, 1), pg_temp.guest(6), '00000000-0000-4000-8000-000000015578', 20000, 'mxn', 'opening',
        'acct_test_5578', 'voucher_200', 2000, '00000000-0000-4000-8000-0000000e5578');
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, basket_lead_id)
values (pg_temp.buy_id(6, 2), pg_temp.guest(6), '00000000-0000-4000-8000-000000015578', 100000, 'mxn', 'opening',
        'acct_test_5578', 'voucher_1000', 20000, pg_temp.buy_id(6, 1));
update public.wallet_purchases set status = 'open', stripe_payment_intent_id = 'pi_basket_5578'
 where id = pg_temp.buy_id(6, 1) or basket_lead_id = pg_temp.buy_id(6, 1);
do $$ begin
  perform public.wallet_credit_purchase(pg_temp.buy_id(6, 1), 'pi_basket_5578', now() - interval '1 minute', now() - interval '1 minute');
  perform public.wallet_credit_purchase(pg_temp.buy_id(6, 2), 'pi_basket_5578', now() - interval '1 minute', now() - interval '1 minute');
end $$;
select is(
  (select (r ->> 'held_cents') || ':' || ((r ->> 'purchase_id')::uuid = pg_temp.buy_id(6, 1))::text
     from public.wallet_dispute_hold_open('dp_5578_6', 'pi_basket_5578') r),
  '142000:true', 'the hold is the basket''s whole face value (MX$220 + MX$1,200), on the lead');

-- ━━━ What is refused or ignored ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  public.wallet_dispute_hold_open('dp_5578_x', 'pi_nobody_5578') ->> 'outcome',
  'no_purchase', 'a dispute on a charge no purchase names holds nothing');
select is(
  public.wallet_dispute_hold_close('dp_5578_3', 'pi_test_5578_3_1', 'won') ->> 'code',
  'bad_outcome', 'a close is released or ended, nothing else');

select * from finish();

rollback;
