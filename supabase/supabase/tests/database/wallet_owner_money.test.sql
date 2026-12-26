-- MESITA-3307, MESITA-7890: place_credits_balance, the Credits Balance on
-- Business › Payments, counts one place's open Commerce account in one universe
-- (a live entry never appears under test), splits what can be spent now from
-- what lands later, and runs for nobody but the service role.
--
-- MESITA-3548: a bill's card row and cash row each record who confirmed them.

begin;

create extension if not exists pgtap with schema public;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a3307', 'maria.lopez@example.com'),
  ('00000000-0000-4000-8000-0000000b3307', null);
insert into public.consumers (id, first_name, last_name) values
  ('00000000-0000-4000-8000-0000000a3307', null, null),
  ('00000000-0000-4000-8000-0000000b3307', 'Ana', 'Ruiz');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013307', 'mesita-3307-probe', 'active', 'generating', 'MXN', 'Money Probe'),
  ('00000000-0000-4000-8000-000000023307', 'mesita-3307-other', 'active', 'generating', 'MXN', 'Other Probe');

-- Three paid MX$200 vouchers, each with MX$20 of bonus: one test voucher all
-- landed, one whose bonus has not landed, and one in the live universe.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id, livemode)
values ('00000000-0000-4000-8000-0000000d3307', '00000000-0000-4000-8000-0000000a3307',
        '00000000-0000-4000-8000-000000013307', 20000, 'mxn', 'open', 'acct_test_3307', 'voucher_200', 2000, 1000, 'cs_test_3307', false),
       ('00000000-0000-4000-8000-0000001d7890', '00000000-0000-4000-8000-0000000b3307',
        '00000000-0000-4000-8000-000000013307', 20000, 'mxn', 'open', 'acct_test_3307', 'voucher_200', 2000, 1000, 'cs_test_7890a', false),
       ('00000000-0000-4000-8000-0000002d7890', '00000000-0000-4000-8000-0000000b3307',
        '00000000-0000-4000-8000-000000013307', 20000, 'mxn', 'open', 'acct_live_3307', 'voucher_200', 2000, 1000, 'cs_live_7890b', true);
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d3307', 'pi_test_3307', now() - interval '1 minute', now() - interval '1 minute');
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000001d7890', 'pi_test_7890a', now() - interval '1 minute', now() + interval '3 hours');
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000002d7890', 'pi_live_7890b', now() - interval '1 minute', now() - interval '1 minute');
end $$;

-- One bill, MX$400, paid at the other place: a card row (MX$150 + a MX$20 card
-- tip) and a cash row (MX$250 + a MX$10 cash tip). Money, but no credit.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents, paid_at)
values ('00000000-0000-4000-8000-0000000a3548', '00000000-0000-4000-8000-0000000b3307', '00000000-0000-4000-8000-000000023307',
        false, 'mxn', 'paid', 1, 40000, 3000, '{}'::jsonb, repeat('a', 64), now() + interval '30 minutes',
        now() + interval '30 minutes', 'cash', 0, 26000, 17000, now());
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents,
                                    tip_cents, currency, status, stripe_account_id, bill_id, part, paid_at)
values ('00000000-0000-4000-8000-0000000d3548', '00000000-0000-4000-8000-0000000b3307',
        '00000000-0000-4000-8000-000000023307', 15000, 0, 15000, 0, 2000, 'mxn', 'paid', 'acct_test_3548',
        '00000000-0000-4000-8000-0000000a3548', 'card', now()),
       ('00000000-0000-4000-8000-0000000e3548', '00000000-0000-4000-8000-0000000b3307',
        '00000000-0000-4000-8000-000000023307', 25000, 0, 0, 25000, 1000, 'mxn', 'paid', null,
        '00000000-0000-4000-8000-0000000a3548', 'outside', now());

create function pg_temp.balance(p_place uuid, p_live boolean) returns text language sql as $$
  select concat_ws('|', j ->> 'available_cents', j ->> 'pending_cents')
    from (select public.place_credits_balance(p_place, p_live) as j) n; $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('authenticated', 'public.place_credits_balance(uuid, boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.place_credits_balance(uuid, boolean)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_credits_balance(uuid, boolean)', 'EXECUTE'),
  'only the service role reads a place''s Credits Balance');

-- ━━━ The balance ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.balance('00000000-0000-4000-8000-000000013307', false), '42000|2000',
  'Available is what can be spent now; a bonus that has not landed is Pending');
select is(pg_temp.balance('00000000-0000-4000-8000-000000013307', true), '22000|0', 'the live universe answers its own credit only');
select is(pg_temp.balance('00000000-0000-4000-8000-000000023307', false), '0|0',
  'a bill paid by card and cash is not credit, and another place''s credit never shows');
select is(pg_temp.balance('00000000-0000-4000-8000-000000099999', false), '0|0', 'a place with no Commerce account holds nothing');

update public.commerce_accounts set status = 'payment_due', terminated_at = now(),
       terminated_by = '00000000-0000-4000-8000-0000000b3307', terminated_role = 'staff', livemode = false,
       owed_cents = 44000, owed_currency = 'mxn'
 where place_id = '00000000-0000-4000-8000-000000013307';
select is(pg_temp.balance('00000000-0000-4000-8000-000000013307', false), '0|0', 'the credit of a terminated account is not counted');
select is((select sum(amount_cents)::int from public.wallet_entries
            where place_id = '00000000-0000-4000-8000-000000013307' and not livemode), 44000, 'though its entries are still there');

-- ━━━ Who confirmed a payment (MESITA-3548) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select string_agg(part || ':' || confirmed_by, ',' order by part) from public.wallet_payments
    where bill_id = '00000000-0000-4000-8000-0000000a3548'),
  'card:stripe,outside:waiter', 'a bill''s card row is confirmed by Stripe and its cash row by the waiter');

select * from finish();

rollback;
