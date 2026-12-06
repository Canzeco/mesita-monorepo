-- MESITA-3544 — Payments Flow v2, step 2: a bill paid outside Mesita. The
-- credit part is held like a card part; the waiter's Received (one RPC, no
-- Stripe) turns it into the spend; a second
-- Received writes nothing; an unconfirmed bill expires with nothing born and
-- its hold released; the Stripe cron never takes an outside bill; every paid
-- row names its confirmer; client roles run none of it.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a3544');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a3544');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013544', 'mesita-3544-probe', 'active', 'generating', 'MXN', 'Outside Probe');
update public.place_google set google_name = 'Outside Probe' where place_id = '00000000-0000-4000-8000-000000013544';

-- The guest holds MX$220 Available at the place (a MX$200 voucher and its
-- bonus, the hour already gone).
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d3544', '00000000-0000-4000-8000-0000000a3544',
        '00000000-0000-4000-8000-000000013544', 20000, 'mxn', 'open', 'acct_test_3544',
        'voucher_200', 2000, 1000, 'cs_test_3544');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d3544', 'pi_test_3544', now() - interval '1 minute', now() - interval '1 minute');
end $$;

-- ━━━ Shape and access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select has_column('public', 'wallet_payments', 'outside_cents', 'payments record the part paid outside Mesita');
select has_column('public', 'wallet_payments', 'confirmed_by', 'payments record who confirmed them');

select ok(
  not has_function_privilege('authenticated', 'public.wallet_open_outside(uuid, uuid, integer, integer, integer, text, boolean, uuid, text, text, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.wallet_expire_outside(timestamptz)', 'EXECUTE'),
  'client roles cannot open or expire an outside bill'
);

select throws_ok(
  $$insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, currency,
                                        status, stripe_account_id)
    values ('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 2000, 0, 1000, 1000, 'mxn',
            'opening', 'acct_test_3544')$$,
  '23514', null,
  'one bill is card or outside, never both'
);

select throws_ok(
  $$insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, currency, status)
    values ('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 1000, 0, 0, 999, 'mxn', 'open')$$,
  '23514', null,
  'the amount is credit + card + outside'
);

-- ━━━ Open ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  wallet_open_outside('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 30000, 30000, 0,
                      'mxn', false, '00000000-0000-4000-8000-0000000e3544', null, null, now() + interval '10 minutes')->>'code',
  'insufficient',
  'more credit than spendable is insufficient'
);

-- MX$500 bill: MX$220 from credit, MX$280 outside, MX$50 tip outside.
create temp table probe on commit drop as
select (wallet_open_outside('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 22000, 28000, 5000,
                            'mxn', false, '00000000-0000-4000-8000-0000000f3544', null, 'T7',
                            now() + interval '10 minutes')->>'payment_id')::uuid as id;

select is(
  (select status from public.wallet_payments where id = (select id from probe)),
  'open',
  'an outside bill opens waiting for the waiter'
);

select is(
  (select held_cents from wallet_balance('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 'mxn', false)),
  22000,
  'its credit part is held at once'
);

select is(
  wallet_open_outside('00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544', 22000, 28000, 5000,
                      'mxn', false, '00000000-0000-4000-8000-0000000f3544', null, 'T7', now() + interval '10 minutes')->>'outcome',
  'in_progress',
  'the same request replays to the open bill'
);

select is(
  (select count(*)::int from wallet_settle_batch(100) b where b.id = (select id from probe)),
  0,
  'the Stripe cron never takes an outside bill'
);

-- The waiter's Received is pay_bill_receive (MESITA-6200 dropped the unused
-- wallet_confirm_outside).
select hasnt_function('public', 'wallet_confirm_outside', 'the unused confirm function is gone');

-- ━━━ Nobody confirms ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, outside_cents, currency, status,
                                    expires_at)
values ('00000000-0000-4000-8000-000000103544', '00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544',
        10000, 0, 10000, 'mxn', 'open', now() - interval '1 minute'),
       ('00000000-0000-4000-8000-000000113544', '00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544',
        10000, 0, 10000, 'mxn', 'open', now() - interval '1 minute');

-- Two statements: a check in the same statement would read the row before
-- the function's update.
select ok(wallet_expire_outside() >= 1, 'the sweep expires outside bills past their expiry');

select is(
  (select status from public.wallet_payments where id = '00000000-0000-4000-8000-000000113544'),
  'expired',
  'an outside bill nobody confirmed closes expired'
);

-- ━━━ Every paid row names its confirmer ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, currency, status, paid_at)
values ('00000000-0000-4000-8000-000000123544', '00000000-0000-4000-8000-0000000a3544', '00000000-0000-4000-8000-000000013544',
        100, 100, 'mxn', 'paid', now());

select is(
  (select confirmed_by from public.wallet_payments where id = '00000000-0000-4000-8000-000000123544'),
  'credit',
  'a credit-only payment is confirmed by the ledger itself'
);

select * from finish();

rollback;
