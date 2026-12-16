-- MESITA-7123 — A place's Commerce accounts. Money only:
--   · the move into account 1 keeps every guest's balance and every place's
--     debt and limit to the cent, and a second run writes nothing;
--   · at most one open account; the next one only when the last is settled
--     and Google says the place is operating;
--   · credit of account 1 never shows in, and never spends at, account 2,
--     which starts with no debt, no limit and an unconfirmed Stripe account;
--   · money that lands late stays in the account it belongs to;
--   · Welcome stays once per guest per place.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(40);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7123'), ('00000000-0000-4000-8000-0000000b7123'),
  ('00000000-0000-4000-8000-0000000c7123'), ('00000000-0000-4000-8000-0000000d7123');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7123'), ('00000000-0000-4000-8000-0000000b7123'),
  ('00000000-0000-4000-8000-0000000c7123'), ('00000000-0000-4000-8000-0000000d7123') on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  ('00000000-0000-4000-8000-000000017123', 'mesita-7123-one', 'active', 'generating', 'MXN', 'Accounts Probe', 'OPERATIONAL'),
  ('00000000-0000-4000-8000-000000027123', 'mesita-7123-two', 'active', 'generating', 'MXN', 'Accounts Probe Two', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000017123', '00000000-0000-4000-8000-0000000c7123', 'owner', 'review');

create function pg_temp.p1() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000017123'::uuid; $$;
create function pg_temp.p2() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000027123'::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000a7123'::uuid; $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000b7123'::uuid; $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000c7123'::uuid; $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000d7123'::uuid; $$;

create function pg_temp.line(p_place uuid, p_local bigint) returns void language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at, decided_at)
  values (p_place, false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', p_local, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'approved', now() - interval '2 days', now() - interval '2 days'); $$;
create function pg_temp.sign(p_place uuid) returns uuid language sql as $$
  select public.loyalty_cards_contract_resign(p_place, 'mxn', pg_temp.owner(), 'x@example.com', 'owner',
    (select version from public.credit_account_terms order by seq desc limit 1),
    (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null); $$;
-- A paid MX$200 voucher with its MX$20, bought 200 days ago so it can be gifted.
create function pg_temp.credit(p_id uuid, p_guest uuid, p_place uuid) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p_id, p_guest, p_place, 20000, 'mxn', 'open', 'acct_test_7123', 'voucher_200', 2000, 0, 'cs_test_' || p_id);
  perform public.wallet_credit_purchase(p_id, 'pi_test_' || p_id, now() - interval '1 minute', now() - interval '1 minute');
  update public.wallet_purchases set paid_at = now() - interval '200 days' where id = p_id;
end $$;
create function pg_temp.avail(p_guest uuid, p_place uuid) returns integer language sql as $$
  select available_cents from public.wallet_balance(p_guest, p_place, 'mxn', false); $$;
create function pg_temp.owed(p_place uuid) returns integer language sql as $$
  select public.wallet_place_outstanding(p_place, 'mxn', false); $$;
create function pg_temp.account(p_place uuid, p_number integer) returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = p_place and number = p_number; $$;
create function pg_temp.open(p_place uuid, p_note text default 'reopened') returns text language sql as $$
  select coalesce(r ->> 'code', r ->> 'number') from (select public.commerce_account_open(p_place, pg_temp.staff(), p_note) r) x; $$;
create function pg_temp.buy(p_place uuid, p_voucher text default 'voucher_200') returns text language sql as $$
  select coalesce(r ->> 'code', r ->> 'ok') from (select public.wallet_open_purchase(jsonb_build_object(
    'consumer_id', pg_temp.beto(), 'place_id', p_place, 'amount_cents', 20000, 'bonus_cents', 2000, 'currency', 'mxn',
    'livemode', false, 'request_id', gen_random_uuid(), 'stripe_account_id', 'acct_test_7123', 'voucher', p_voucher,
    'application_fee_cents', 0, 'welcome_rules', true), '[]'::jsonb, null) r) x; $$;

-- ━━━ Account 1 opens by itself ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.commerce_accounts', 'SELECT')
    and not has_table_privilege('authenticated', 'public.commerce_accounts', 'SELECT')
    and not has_function_privilege('authenticated', 'public.commerce_account_open(uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.commerce_account_open(uuid, uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.commerce_account_open(uuid, uuid, text)', 'EXECUTE'),
  'no client reads the accounts; only the service role opens one');
select is(pg_temp.open(pg_temp.p1()), 'no_account', 'a place that never had one: the first is not staff''s to open');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.p1(), 'acct_test_7123', false, true);
select is((select number || '|' || status from public.commerce_accounts where place_id = pg_temp.p1()), '1|open',
  'connecting Stripe opens account 1');

select pg_temp.line(pg_temp.p1(), 1000000);
select pg_temp.sign(pg_temp.p1());
select pg_temp.credit('00000000-0000-4000-8000-0000001c7123', pg_temp.ana(), pg_temp.p1());
select pg_temp.credit('00000000-0000-4000-8000-0000002c7123', pg_temp.beto(), pg_temp.p1());
select pg_temp.credit('00000000-0000-4000-8000-0000003c7123', pg_temp.ana(), pg_temp.p2());
create temp table gift as
  select public.wallet_send_credit(pg_temp.ana(), pg_temp.p1(), 5000, 'mxn', false, gen_random_uuid(), repeat('7', 64)) as r;
select is((select r ->> 'outcome' from gift), 'sent', 'Ana sends MX$50 of her credit to a link');

-- ━━━ The move ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table before as
  select x.place_id, x.guest, pg_temp.avail(x.guest, x.place_id) as credit, pg_temp.owed(x.place_id) as owed,
         public.place_credit_limit(x.place_id, false) as credit_limit
    from (values (pg_temp.p1(), pg_temp.ana()), (pg_temp.p1(), pg_temp.beto()), (pg_temp.p2(), pg_temp.ana())) x(place_id, guest);
select is((select string_agg(concat_ws('|', credit, owed, credit_limit), ' ' order by place_id, guest) from before),
  '17000|44000|1000000 22000|44000|1000000 22000|22000|0', 'the money before the move');

-- The ledger as it was before this migration: no row names an account.
do $$
declare t text;
begin
  foreach t in array array['loyalty_cards_contracts', 'place_credit_lines', 'wallet_purchases', 'wallet_entries',
                           'wallet_gifts', 'wallet_payments'] loop
    execute format('alter table public.%I alter column commerce_account_id drop not null', t);
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set commerce_account_id = null', t);
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;
delete from public.commerce_accounts;
select is(pg_temp.owed(pg_temp.p1()), 0, 'with no account there is nothing to read');
select is(internal.commerce_accounts_backfill(), 2, 'the move opens account 1 at both places');
select is_empty(
  $$select place_id, guest, credit, owed, credit_limit from before
    except select x.place_id, x.guest, pg_temp.avail(x.guest, x.place_id), pg_temp.owed(x.place_id),
                  public.place_credit_limit(x.place_id, false) from before x$$,
  'every guest''s credit, every place''s debt and limit are what they were');
select is(
  (select count(*)::int from (
     select commerce_account_id, place_id from public.loyalty_cards_contracts union all
     select commerce_account_id, place_id from public.place_credit_lines union all
     select commerce_account_id, place_id from public.wallet_purchases union all
     select commerce_account_id, place_id from public.wallet_entries union all
     select commerce_account_id, place_id from public.wallet_gifts union all
     select commerce_account_id, place_id from public.wallet_payments) r
    where not exists (select 1 from public.commerce_accounts a
                       where a.id = r.commerce_account_id and a.place_id = r.place_id and a.number = 1)),
  0, 'every row names its own place''s account 1');
select is(internal.commerce_accounts_backfill(), 0, 'a second run opens nothing');

-- ━━━ One open account ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$insert into public.commerce_accounts (place_id, number) values (pg_temp.p1(), 2)$$,
  '23514', null, 'a second account is refused while the first is open');
select ok(
  (select indexdef like '%UNIQUE%(place_id) WHERE (status = ''open''::text)' from pg_indexes
    where indexname = 'commerce_accounts_one_open'),
  'and two at the same moment hit one unique index');
select is(pg_temp.open(pg_temp.p1()), 'already_open', 'staff cannot open one over an open one');
select throws_ok(
  $$insert into public.wallet_entries (consumer_id, place_id, commerce_account_id, kind, amount_cents, currency, livemode, available_at, purchase_id)
    values (pg_temp.ana(), pg_temp.p1(), pg_temp.account(pg_temp.p2(), 1), 'reversal', -100, 'mxn', false, now(), '00000000-0000-4000-8000-0000001c7123')$$,
  '23514', null, 'a ledger entry cannot name another place''s account');

-- ━━━ The last one must be settled ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function pg_temp.terminate() returns void language sql as $$
  update public.commerce_accounts set status = 'payment_due', terminated_at = now(), terminated_by = pg_temp.staff(),
         terminated_role = 'staff', livemode = false, owed_cents = 44000, owed_currency = 'mxn'
   where id = pg_temp.account(pg_temp.p1(), 1); $$;
select pg_temp.terminate();
select is(pg_temp.open(pg_temp.p1()), 'not_settled', 'a payment is due: no new account');
select throws_ok($$update public.commerce_accounts set owed_cents = 0 where id = pg_temp.account(pg_temp.p1(), 1)$$,
  '23514', null, 'the debt fixed at the end never changes');
select is(pg_temp.avail(pg_temp.ana(), pg_temp.p1()), 0, 'the credit of a terminated account is not credit any more');
select is(pg_temp.buy(pg_temp.p1()), 'place_cap', 'it sells nothing');
select is(
  (select public.wallet_send_credit(pg_temp.beto(), pg_temp.p1(), 1000, 'mxn', false, gen_random_uuid(), repeat('8', 64)) ->> 'code'),
  'insufficient', 'and nothing of it is sent');
select throws_like($$select pg_temp.credit(gen_random_uuid(), pg_temp.ana(), pg_temp.p1())$$,
  'commerce_account_terminated%', 'no new money row is born on it');
select is(
  (select public.admin_grant_credit_line(pg_temp.p1(), false, 1800000, 'a note', pg_temp.staff(), 'staff@example.com') ->> 'code'),
  'commerce_account_terminated', 'and it gets no line');
update public.commerce_accounts set status = 'in_collection' where id = pg_temp.account(pg_temp.p1(), 1);
select is(pg_temp.open(pg_temp.p1()), 'not_settled', 'in collection: no new account');
update public.commerce_accounts set status = 'clearing' where id = pg_temp.account(pg_temp.p1(), 1);
select is(pg_temp.open(pg_temp.p1()), 'not_settled', 'the payment is clearing: no new account');
update public.commerce_accounts set status = 'settled', settled_at = now() where id = pg_temp.account(pg_temp.p1(), 1);
select throws_ok($$update public.commerce_accounts set status = 'open', settled_at = null where id = pg_temp.account(pg_temp.p1(), 1)$$,
  '23514', null, 'nothing returns to open');

-- ━━━ And Google must say the place is operating ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.places set business_status = 'CLOSED_PERMANENTLY' where id = pg_temp.p1();
select is(pg_temp.open(pg_temp.p1()), 'not_operating', 'Google says closed: no new account');
update public.places set business_status = null where id = pg_temp.p1();
select is(pg_temp.open(pg_temp.p1()), 'not_operating', 'Google says nothing: no new account');
update public.places set business_status = 'OPERATIONAL', closed_at = now(), closed_by = pg_temp.staff(), closed_note = 'closed' where id = pg_temp.p1();
select is(pg_temp.open(pg_temp.p1()), 'place_closed', 'a place Mesita closed: no new account');
update public.places set closed_at = null, closed_by = null, closed_note = null where id = pg_temp.p1();
select is(pg_temp.open(pg_temp.p1(), ' '), 'note_required', 'staff say why');
select is(pg_temp.open(pg_temp.p1()), '2', 'settled and operating: account 2 opens');

-- ━━━ Account 2 starts empty ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  concat_ws('|', pg_temp.owed(pg_temp.p1()), public.place_credit_limit(pg_temp.p1(), false),
            (select count(*) from public.loyalty_cards_contracts where commerce_account_id = pg_temp.account(pg_temp.p1(), 2)),
            (select charges_enabled::text || owner_confirmed::text from public.place_payment_accounts where place_id = pg_temp.p1())),
  '0|0|0|falsefalse', 'no debt, no limit, no signature, and the owner must confirm Stripe');
select is(
  concat_ws('|', pg_temp.avail(pg_temp.ana(), pg_temp.p1()), pg_temp.avail(pg_temp.beto(), pg_temp.p1()),
            (select count(*) from public.wallet_balances(pg_temp.ana(), false) where place_id = pg_temp.p1()),
            (select count(*) from public.wallet_balances(pg_temp.ana(), false) where place_id = pg_temp.p2())),
  '0|0|0|1', 'the credit of account 1 shows in no balance here; another place''s is untouched');
select is((select public.wallet_claim_gift(repeat('7', 64), pg_temp.beto(), false) ->> 'code'), 'gone',
  'a link of account 1 gives nothing at account 2');

select pg_temp.sign(pg_temp.p1());
select pg_temp.line(pg_temp.p1(), 1800000);
select is(
  concat_ws('|', pg_temp.owed(pg_temp.p1()), public.place_credit_limit(pg_temp.p1(), false),
            (select count(*) from public.loyalty_cards_contracts where place_id = pg_temp.p1() and ended_at is null)),
  '0|1800000|2', 'a new signature beside the old one, and only the new line counts');
select pg_temp.credit('00000000-0000-4000-8000-0000004c7123', pg_temp.ana(), pg_temp.p1());
select is(concat_ws('|', pg_temp.avail(pg_temp.ana(), pg_temp.p1()), pg_temp.owed(pg_temp.p1())), '22000|22000',
  'a sale at account 2 is all its guest holds and all it owes');

-- ━━━ Late money stays where it belongs ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((select public.wallet_take_back_gift((r ->> 'gift_id')::uuid, pg_temp.ana()) ->> 'outcome' from gift), 'taken_back',
  'Ana takes her old link back');
select is((select public.wallet_refund_purchase('00000000-0000-4000-8000-0000001c7123', 20000, 'refund') ->> 'reversed_cents'), '22000',
  'a card refund of her old purchase finds all its own credit');
select is(
  concat_ws('|', pg_temp.avail(pg_temp.ana(), pg_temp.p1()), pg_temp.owed(pg_temp.p1()),
            (select sum(amount_cents) from public.wallet_entries
              where consumer_id = pg_temp.ana() and commerce_account_id = pg_temp.account(pg_temp.p1(), 1))),
  '22000|22000|0', 'both land in account 1, and account 2 does not move');

-- ━━━ Welcome is the place's ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.buy(pg_temp.p1(), 'voucher_welcome'), 'welcome_used',
  'a guest who bought at account 1 gets no second Welcome at account 2');

-- ━━━ A place can still be deleted, an ended account cannot ━━━━━━━━━━━━━━━━━━

select throws_ok($$delete from public.commerce_accounts where id = pg_temp.account(pg_temp.p1(), 1)$$,
  '55000', null, 'an ended account is a record: no delete');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000037123', 'mesita-7123-three', 'active', 'generating', 'MXN', 'Accounts Probe Three');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode) values
  ('00000000-0000-4000-8000-000000037123', 'acct_test_7123c', false);
select lives_ok($$delete from public.places where id = '00000000-0000-4000-8000-000000037123'$$,
  'a place whose account signed and sold nothing is deleted with it');

select * from finish();
rollback;
