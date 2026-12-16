-- MESITA-6616 (money): wallet_closure_cancel subtracts the guest's open bill
-- holds. A guest with MX$1,000 + MX$150 bonus and a MX$100 gift (Available
-- MX$1,250) accepts a bill that holds MX$200; the place closes and the paid
-- part is reversed. The cancel of the MX$150 bonus may take only what the
-- hold leaves (MX$50), so when the waiter closes the bill the ledger ends at
-- zero, never below.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

create function pg_temp.guest() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000a6616'::uuid $$;
create function pg_temp.sender() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000b6616'::uuid $$;
create function pg_temp.place() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000006616'::uuid $$;
create function pg_temp.pid() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000c6616'::uuid $$;
create function pg_temp.pay() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000d6616'::uuid $$;
create function pg_temp.gift() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000e6616'::uuid $$;
create function pg_temp.ledger() returns integer language sql as $$
  select coalesce(sum(amount_cents), 0)::integer from public.wallet_entries
   where consumer_id = pg_temp.guest() and place_id = pg_temp.place() $$;

insert into auth.users (id) values (pg_temp.guest()), (pg_temp.sender());
insert into public.consumers (id) values (pg_temp.guest()), (pg_temp.sender());
insert into public.places (id, slug, status, content_status, currency, name) values
  (pg_temp.place(), 'mesita-6616-probe', 'active', 'generating', 'MXN', 'Closure Hold Probe');
update public.place_google set google_name = 'Closure Hold Probe' where place_id = pg_temp.place();

-- MX$1,000 + MX$150 bonus, landed.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.pid(), pg_temp.guest(), pg_temp.place(), 100000, 'mxn', 'open', 'acct_test_6616',
        'voucher_1000', 15000, 0, 'cs_test_6616');
select public.wallet_credit_purchase(pg_temp.pid(), 'pi_test_6616', now() - interval '1 hour', now() - interval '1 hour');

-- A MX$100 gift another guest sent, landed.
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id)
values (pg_temp.gift(), pg_temp.sender(), pg_temp.place(), 10000, 'mxn', false,
        repeat('a', 64), '00000000-0000-4000-8000-0000000f6616');
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
values (pg_temp.guest(), pg_temp.place(), 'gift_in', 10000, 'mxn', pg_temp.gift(), false, now() - interval '1 hour');

-- The accepted bill: MX$200 of credit held by an open payment.
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, stripe_account_id)
values (pg_temp.pay(), pg_temp.guest(), pg_temp.place(), 20000, 20000, 0, 'mxn', 'open', 'acct_test_6616');

select is((select available_cents from public.wallet_balance(pg_temp.guest(), pg_temp.place(), 'mxn', false)), 125000,
  'the guest starts with MX$1,250 Available');

update public.places set closed_at = now(), closed_by = pg_temp.guest(), closed_note = 'probe' where id = pg_temp.place();

-- The paid part reversed, as the issue's scenario has it.
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
values (pg_temp.guest(), pg_temp.place(), 'reversal', -100000, 'mxn', pg_temp.pid(), false, now(), 'refund');

select is((public.wallet_closure_cancel(pg_temp.pid(), 15000) ->> 'cancelled_cents')::integer, 5000,
  'the bonus cancel takes only what the MX$200 hold leaves of the MX$250: MX$50');
select is(pg_temp.ledger(), 20000, 'the ledger still covers the held bill');
select is((public.wallet_closure_cancel(pg_temp.pid(), 15000) ->> 'cancelled_cents')::integer, 0,
  'a second call takes nothing while the bill holds the rest');

-- The waiter closes the bill: pay_bill_pay's write, which checks no balance.
update public.wallet_payments set status = 'paid', paid_at = now(), updated_at = now() where id = pg_temp.pay();
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode, available_at)
values (pg_temp.guest(), pg_temp.place(), 'spend', -20000, 'mxn', pg_temp.pay(), false, now());

select is(pg_temp.ledger(), 0, 'after the bill is paid the ledger is zero, never negative');
select ok(
  has_function_privilege('service_role', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.wallet_closure_cancel(uuid, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.wallet_closure_cancel(uuid, integer)', 'execute'),
  'still service role only');

select * from finish();
rollback;
