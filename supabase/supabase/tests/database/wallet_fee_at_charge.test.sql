-- MESITA-5610 (money) — the stamp a voucher purchase carries when its charge
-- carries Mesita's fee, against Postgres.
--
-- The stamp is one statement, sent by the Edge Functions as the service role
-- (_shared/wallet/purchases.ts, markPurchaseFeeAtCharge) right before the
-- PaymentIntent is created:
--
--   update wallet_purchases set fee_collected = 'application_fee', updated_at = now
--    where (id = lead or basket_lead_id = lead)
--      and status = 'opening' and stripe_payment_intent_id is null
--
-- pg_temp.mark below is that statement, run as service_role. That the Edge
-- Function sends exactly these filters and these two columns is pinned by
-- _shared/wallet/fee.test.ts ("marking a purchase"), so the two cannot drift
-- apart unseen.
--
-- Here: a purchase marked at the charge stores 'application_fee' and keeps
-- its amount, through the PaymentIntent being named and the payment landing;
-- a basket is marked whole; a purchase that is not marked, or that can no
-- longer be (it names a PaymentIntent, or it failed), is unchanged. A mark
-- and a PaymentIntent at the same moment are wallet_fee_at_charge_concurrent.

begin;

create extension if not exists pgtap with schema public;

select plan(19);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '5610')::uuid; $$;
create function pg_temp.buy_id(p_n integer, p_line integer default 0) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000c' || p_line::text || p_n::text || '05610')::uuid; $$;

-- The statement markPurchaseFeeAtCharge sends, as the role that sends it;
-- answers how many rows it wrote.
create function pg_temp.mark(p_lead uuid) returns integer language plpgsql as $$
declare
  n integer;
begin
  set local role service_role;
  with u as (
    update public.wallet_purchases
       set fee_collected = 'application_fee', updated_at = now()
     where (id = p_lead or basket_lead_id = p_lead)
       and status = 'opening' and stripe_payment_intent_id is null
    returning id)
  select count(*)::integer into n from u;
  reset role;
  return n;
end $$;
-- The statement openPurchasePi sends next: opening → open, naming the PaymentIntent.
create function pg_temp.name_pi(p_lead uuid, p_pi text) returns integer language plpgsql as $$
declare
  n integer;
begin
  set local role service_role;
  with u as (
    update public.wallet_purchases
       set status = 'open', stripe_payment_intent_id = p_pi, updated_at = now()
     where (id = p_lead or basket_lead_id = p_lead)
       and status = 'opening' and stripe_payment_intent_id is null and stripe_checkout_session_id is null
    returning id)
  select count(*)::integer into n from u;
  reset role;
  return n;
end $$;

-- How a purchase stands: status|fee_collected|fee|PaymentIntent.
create function pg_temp.stands(p_n integer, p_line integer default 0) returns text language sql as $$
  select concat_ws('|', status, fee_collected, application_fee_cents, coalesce(stripe_payment_intent_id, 'no pi'))
    from public.wallet_purchases where id = pg_temp.buy_id(p_n, p_line); $$;

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015610', 'mesita-5610-probe', 'active', 'generating', 'MXN', 'Fee Stamp Probe');
update public.place_google set google_name = 'Fee Stamp Probe' where place_id = '00000000-0000-4000-8000-000000015610';
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 6) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 6) g on conflict do nothing;

-- An opening MX$200 voucher with a stored MX$10 fee; fee_collected is left to
-- the column's default, as wallet_open_purchase leaves it.
create function pg_temp.opening(p_n integer) returns void language sql as $$
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, updated_at)
  values (pg_temp.buy_id(p_n), pg_temp.guest(p_n), '00000000-0000-4000-8000-000000015610', 20000, 'mxn', 'opening',
          'acct_test_5610', 'voucher_200', 2000, 1000, now() - interval '1 hour'); $$;

select pg_temp.opening(g) from generate_series(1, 6) g;
-- Guest 2's purchase is a basket: an MX$1,000 follower with a stored MX$50 fee.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, basket_lead_id, updated_at)
values (pg_temp.buy_id(2, 1), pg_temp.guest(2), '00000000-0000-4000-8000-000000015610', 100000, 'mxn', 'opening',
        'acct_test_5610', 'voucher_1000', 20000, 5000, pg_temp.buy_id(2), now() - interval '1 hour');
-- Guest 4's purchase already names its PaymentIntent; guest 5's failed.
select pg_temp.name_pi(pg_temp.buy_id(4), 'pi_test_5610_4');
update public.wallet_purchases set status = 'failed', stripe_error = 'card_declined' where id = pg_temp.buy_id(5);

-- ━━━ Before any mark ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.stands(1), 'opening|invoice|1000|no pi',
  'a purchase opens with its fee stored and no stamp: the column default');

-- ━━━ A purchase marked at the charge ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.mark(pg_temp.buy_id(1)), 1, 'the mark writes the one row');
select is(pg_temp.stands(1), 'opening|application_fee|1000|no pi',
  'marked at the charge: fee_collected = application_fee, the stored amount untouched');
select ok((select updated_at > now() - interval '1 minute' from public.wallet_purchases where id = pg_temp.buy_id(1)),
  'the mark moves updated_at');
select is(pg_temp.mark(pg_temp.buy_id(1)), 1, 'a second try of the same tap marks it again');
select is(pg_temp.stands(1), 'opening|application_fee|1000|no pi', 'and nothing else moves');

-- The PaymentIntent is named, then the payment lands: the stamp and the amount stay.
select is(pg_temp.name_pi(pg_temp.buy_id(1), 'pi_test_5610_1'), 1, 'the PaymentIntent is named on the marked row');
select is(pg_temp.stands(1), 'open|application_fee|1000|pi_test_5610_1', 'open, still marked');
select is(
  (public.wallet_credit_purchase(pg_temp.buy_id(1), 'pi_test_5610_1', now(), now()))->>'outcome', 'credited',
  'the payment lands');
select is(pg_temp.stands(1), 'paid|application_fee|1000|pi_test_5610_1',
  'a paid purchase marked at the charge stores application_fee and its amount');

-- ━━━ A basket is marked whole ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.mark(pg_temp.buy_id(2)), 2, 'the mark writes the lead and its follower in one statement');
select is(pg_temp.stands(2) || ' · ' || pg_temp.stands(2, 1),
  'opening|application_fee|1000|no pi · opening|application_fee|5000|no pi',
  'each row is marked and keeps its own stored fee');

-- ━━━ An unmarked purchase is unchanged ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.stands(3), 'opening|invoice|1000|no pi',
  'a purchase nobody marked reads invoice with its fee, after its neighbours were marked');
select ok((select updated_at < now() - interval '30 minutes' from public.wallet_purchases where id = pg_temp.buy_id(3)),
  'and was not written at all');
select is(pg_temp.name_pi(pg_temp.buy_id(3), 'pi_test_5610_3'), 1, 'its PaymentIntent is named');
select is(
  (public.wallet_credit_purchase(pg_temp.buy_id(3), 'pi_test_5610_3', now(), now()))->>'outcome'
    || ' ' || pg_temp.stands(3),
  'credited paid|invoice|1000|pi_test_5610_3',
  'paid without the fee: invoice, the amount as stored');

-- ━━━ A mark that comes too late changes nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.mark(pg_temp.buy_id(4)) || ' ' || pg_temp.stands(4), '0 open|invoice|1000|pi_test_5610_4',
  'a purchase that names its PaymentIntent cannot be marked: the charge was made without the fee');
select is(pg_temp.mark(pg_temp.buy_id(5)) || ' ' || pg_temp.stands(5), '0 failed|invoice|1000|no pi',
  'a failed purchase cannot be marked');

-- ━━━ Only the two words ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  format($$update public.wallet_purchases set fee_collected = 'stripe' where id = %L$$, pg_temp.buy_id(6)),
  '23514', null,
  'fee_collected holds application_fee or invoice, nothing else');

select * from finish();
rollback;
