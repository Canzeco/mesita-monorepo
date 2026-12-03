-- MESITA-3304 — W2a: paying from credit. A paid credit-only payment and its
-- spend entry come off Available at once, an open mixed payment's credit is
-- held, wallet_balances agrees with wallet_balance, a proof token is 22
-- base64url characters, and nobody but the service role runs wallet_balances.
-- (The writer, wallet_pay_credit, was dropped in MESITA-5457; the fixture
-- below writes the rows it wrote.)

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a3304'),
  ('00000000-0000-4000-8000-0000000b3304');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a3304'),
  ('00000000-0000-4000-8000-0000000b3304');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013304', 'mesita-3304-probe-one', 'active', 'generating', 'MXN', 'Pay Probe One'),
  ('00000000-0000-4000-8000-000000023304', 'mesita-3304-probe-two', 'active', 'generating', 'MXN', 'Pay Probe Two');
update public.place_google set google_name = 'Pay Probe One' where place_id = '00000000-0000-4000-8000-000000013304';
update public.place_google set google_name = 'Pay Probe Two' where place_id = '00000000-0000-4000-8000-000000023304';

-- Guest A holds MX$220 Available at place one: a MX$200 voucher plus its
-- MX$20 bonus, credited with an hour already gone by.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d3304', '00000000-0000-4000-8000-0000000a3304',
        '00000000-0000-4000-8000-000000013304', 20000, 'mxn', 'open', 'acct_test_3304',
        'voucher_200', 2000, 1000, 'cs_test_3304');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d3304', 'pi_test_3304', now() - interval '1 minute', now() - interval '1 minute');
end $$;

-- ━━━ Shape and access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_column('public', 'wallet_payments', 'proof_token', 'payments carry a proof token');
select has_column('public', 'wallet_payments', 'proof_seen_at', 'payments carry the seen stamp');

select ok(
  not has_function_privilege('authenticated', 'public.wallet_balances(uuid, boolean, timestamptz)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.wallet_balances(uuid, boolean, timestamptz)', 'EXECUTE'),
  'client roles cannot run wallet_balances'
);

select throws_ok(
  $$insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, currency, status, paid_at, proof_token)
    values ('00000000-0000-4000-8000-0000000b3304', '00000000-0000-4000-8000-000000023304', 100, 100, 'mxn', 'paid', now(), 'short')$$,
  '23514', null,
  'a proof token is 22 base64url characters or nothing'
);

-- ━━━ A credit-only payment ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Guest A pays MX$50 from credit: one paid payment and one spend entry,
-- Available at once.
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, tip_cents,
                                    currency, status, paid_at, request_id, ticket, proof_token, livemode)
values ('00000000-0000-4000-8000-0000000f3304', '00000000-0000-4000-8000-0000000a3304',
        '00000000-0000-4000-8000-000000013304', 5000, 5000, 0, 0, 'mxn', 'paid', now(),
        '00000000-0000-4000-8000-00000000a001', 'T-12', 'aaaaaaaaaaaaaaaaaaaaa1', false);
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
values ('00000000-0000-4000-8000-0000000a3304', '00000000-0000-4000-8000-000000013304', 'spend', -5000, 'mxn',
        '00000000-0000-4000-8000-0000000f3304', false, now());

select is(
  (select available_cents from wallet_balance('00000000-0000-4000-8000-0000000a3304', '00000000-0000-4000-8000-000000013304', 'mxn', false)),
  17000,
  'a guest with MX$220 who paid MX$50 has MX$170 Available after it'
);

-- ━━━ An open mixed payment holds its credit (W2b) ━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status,
                                    stripe_account_id, request_id)
values ('00000000-0000-4000-8000-0000000a3304', '00000000-0000-4000-8000-000000013304', 2500, 2000, 500, 'mxn', 'open',
        'acct_test_3304', '00000000-0000-4000-8000-00000000a007');

select is(
  (select spendable_cents from wallet_balance('00000000-0000-4000-8000-0000000a3304', '00000000-0000-4000-8000-000000013304', 'mxn', false)),
  15000,
  'an open mixed payment holds MX$20 of the MX$170'
);

-- ━━━ wallet_balances agrees with wallet_balance ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select results_eq(
  $$select available_cents, pending_cents, held_cents, spendable_cents
      from wallet_balances('00000000-0000-4000-8000-0000000a3304', false)
     where place_id = '00000000-0000-4000-8000-000000013304' and currency = 'mxn'$$,
  $$select available_cents, pending_cents, held_cents, spendable_cents
      from wallet_balance('00000000-0000-4000-8000-0000000a3304', '00000000-0000-4000-8000-000000013304', 'mxn', false)$$,
  'wallet_balances answers what wallet_balance answers at a place with a hold'
);

select is(
  (select count(*)::int from wallet_balances('00000000-0000-4000-8000-0000000a3304', false)),
  1,
  'one row per place with entries or open payments in this universe'
);

select is(
  (select count(*)::int from wallet_balances('00000000-0000-4000-8000-0000000a3304', true)),
  0,
  'and none from the other universe'
);

select * from finish();

rollback;
