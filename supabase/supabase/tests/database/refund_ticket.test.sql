-- MESITA-7131 — the guest's Refund (money): what Mesita owes one guest for
-- credit locked at a place whose Merchant account ended.
--   · nothing is paid unless the account is settled, the flag is on and the
--     guest has a bank account, and only the row's own amount;
--   · a dispute of the restaurant that lands between ready and Pay sends
--     nothing, and the refund waits again;
--   · a refund is paid once: one payout however many presses;
--   · the amount never changes while a payout carries it, and follows the
--     guest's credit again when that payout failed;
--   · a returned payout can be paid again;
--   · locked credit is spendable in no state, nor under the next account;
--   · one restaurant's payment never pays the guest of another one;
--   · a guest reads only their own; test and live never mix;
--   · each notice is written once;
--   · money staff could not recover is said once to each guest it was owed to,
--     pays nobody, and a payment that arrives later still reaches them.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(47);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select pg_temp.id('a7131'); $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select pg_temp.id('b7131'); $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('c7131'); $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select pg_temp.id('d7131'); $$;
create function pg_temp.p1() returns uuid language sql immutable as $$ select pg_temp.id('17131'); $$;

insert into auth.users (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff()]) x;
insert into public.consumers (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff()]) x
  on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  (pg_temp.p1(), 'mesita-7131-one', 'active', 'generating', 'MXN', 'Refund Probe', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.p1(), pg_temp.owner(), 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.p1(), 'acct_test_7131', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values (pg_temp.p1(), false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');
create function pg_temp.sign() returns void language sql as $$
  select public.loyalty_cards_contract_resign(pg_temp.p1(), 'mxn', pg_temp.owner(), 'x@example.com', 'owner',
  (select version from public.credit_account_terms order by seq desc limit 1),
  (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null); $$;
select pg_temp.sign();
update public.place_settings set voucher_200 = true, prepayments = true where place_id = pg_temp.p1();

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('global_payouts', p_on) where id = 1; $$;
-- A paid MX$200 voucher with its MX$20: MX$220 owed to its guest.
create function pg_temp.credit(p_id uuid, p_guest uuid) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p_id, p_guest, pg_temp.p1(), 20000, 'mxn', 'open', 'acct_test_7131', 'voucher_200', 2000, 0, 'cs_test_' || p_id);
  perform public.wallet_credit_purchase(p_id, 'pi_test_' || p_id, now() - interval '200 days', now() - interval '200 days');
end $$;
create function pg_temp.account() returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = pg_temp.p1() and number = 1; $$;
create function pg_temp.refund(p_guest uuid) returns uuid language sql as $$
  select id from public.commerce_refunds where commerce_account_id = pg_temp.account() and consumer_id = p_guest; $$;
-- One press of Pay: its answer, and the payout's status.
create function pg_temp.pay(p_press integer, p_guest uuid, p_cents integer default 22000, p_as uuid default null,
                            p_live boolean default false, p_currency text default 'mxn') returns text language sql as $$
  select coalesce(r ->> 'code', concat_ws('|', r ->> 'result', r -> 'payout' ->> 'status', r -> 'payout' ->> 'amount_cents'))
    from (select public.refund_payout_open(pg_temp.id('d00' || p_press), coalesce(p_as, p_guest), p_live, 'refund',
                                           array[pg_temp.refund(p_guest)], p_cents, p_currency, pg_temp.staff()) r) x; $$;
create function pg_temp.payout(p_press integer) returns uuid language sql as $$
  select id from public.payouts where request_id = pg_temp.id('d00' || p_press); $$;
create function pg_temp.moves(p_press integer, p_status text) returns void language sql as $$
  update public.payouts set status = p_status, stripe_payout_id = coalesce(stripe_payout_id, 'poi_' || p_press),
         posted_at = case when p_status = 'posted' then now() end,
         returned_at = case when status = 'posted' then now() else returned_at end
   where request_id = pg_temp.id('d00' || p_press); $$;
create function pg_temp.account_is(p_status text) returns void language sql as $$
  update public.commerce_accounts set status = p_status, settled_at = case when p_status = 'settled' then now() end
   where id = pg_temp.account(); $$;
-- What Stripe answers about the restaurant's payment, through its one writer:
-- paid in full, the money not available yet, with whatever the case changes.
create function pg_temp.stripe_says(p_more jsonb default '{}'::jsonb) returns text language sql as $$
  select public.commerce_debt_payment_sync(pg_temp.id('de7131'), jsonb_build_object(
    'session_id', 'cs_debt_7131', 'session', 'complete', 'paid', true, 'amount_cents', 44000, 'currency', 'mxn', 'livemode', false,
    'payment_intent', 'pi_debt_7131', 'charge', 'ch_debt_7131', 'refunded_cents', 0, 'dispute', null,
    'balance', jsonb_build_object('available', false, 'available_on', '2027-02-10T00:00:00Z')) || p_more) ->> 'account_status'; $$;
create function pg_temp.available(p_more jsonb default '{}'::jsonb) returns text language sql as $$
  select pg_temp.stripe_says('{"balance": {"available": true, "available_on": "2027-02-10T00:00:00Z"}}'::jsonb || p_more); $$;
-- What the guest could spend at the place, and what is owed them there.
create function pg_temp.holds(p_guest uuid) returns text language sql as $$
  select concat_ws('|', b.available_cents, b.spendable_cents,
                   (select amount_cents from public.commerce_refunds where id = pg_temp.refund(p_guest)))
    from public.wallet_balance(p_guest, pg_temp.p1(), 'mxn', false) b; $$;
create function pg_temp.told(p_kind text, p_guest uuid) returns integer language sql as $$
  select count(*)::int from public.consumer_notifications where kind = p_kind and consumer_id = p_guest; $$;
create function pg_temp.facts(p_guest uuid) returns text language sql as $$
  select string_agg(concat_ws('|', f.consumer_id = p_guest, f.amount_cents, f.account_status, f.payee ->> 'ready', f.payout ->> 'status'), '~')
    from public.commerce_refund_facts(false, p_guest) f; $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r,
                  unnest(array['public.commerce_refund_facts(boolean, uuid, uuid, integer, integer, uuid)',
                               'public.refund_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid)',
                               'internal.refund_notice(text, uuid, text)']) f
     where has_function_privilege(r, f, 'EXECUTE')),
  'no client role reads or pays a refund');

-- Ana and Beto hold MX$220 each when the account ends.
select pg_temp.credit(pg_temp.id('1c7131'), pg_temp.ana());
select pg_temp.credit(pg_temp.id('2c7131'), pg_temp.beto());
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"commerce_terminate": true}'::jsonb where id = 1;
select public.commerce_account_terminate(pg_temp.p1(), pg_temp.account(), 44000, false, pg_temp.owner(), 'owner', null);
insert into public.payees (id, consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.id('f7131'), pg_temp.ana(), false, 'acct_7131a', 'bank_1', true);
update public.payout_config set refund_account = 'fa_refunds_7131' where livemode = false;

-- ━━━ Nothing is paid before the place's money is here ━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(true);
select is(pg_temp.pay(1, pg_temp.ana()), 'not_settled', 'the place has not paid: nothing is sent');
select pg_temp.account_is('in_collection');
select is(concat_ws('~', pg_temp.pay(1, pg_temp.ana()), pg_temp.holds(pg_temp.ana())), 'not_settled~0|0|22000', 'nor in collection, and the credit stays locked');
-- Staff could not recover it (MESITA-7180).
create function pg_temp.says_lost(p_action text) returns text language sql as $$
  select coalesce(r ->> 'code', r ->> 'status') from (
    select public.commerce_collection_move(pg_temp.p1(), pg_temp.account(), p_action, null, 'Probe', pg_temp.staff()) r) x; $$;
create function pg_temp.lost() returns boolean language sql as $$
  select not_recovered_at is not null from public.commerce_refund_facts(false, pg_temp.ana()); $$;
select is(concat_ws('|', pg_temp.says_lost('not_recovered'), pg_temp.lost(), pg_temp.says_lost('not_recovered')), 'in_collection|t|already_not_recovered', 'staff say it once');
select is(concat_ws('~', pg_temp.pay(1, pg_temp.ana()), pg_temp.holds(pg_temp.ana())), 'not_settled~0|0|22000', 'nothing is paid, and the credit comes back to nobody');
select is(concat_ws('|', pg_temp.told('refund_not_recovered', pg_temp.ana()), pg_temp.told('refund_not_recovered', pg_temp.beto())), '1|1', 'each guest is told');
select is(concat_ws('|', pg_temp.says_lost('take_back'), pg_temp.lost(), pg_temp.says_lost('not_recovered')), 'payment_due|f|not_in_collection', 'taking it back undoes it');
select pg_temp.account_is('in_collection');
select is(concat_ws('|', pg_temp.says_lost('not_recovered'), pg_temp.told('refund_not_recovered', pg_temp.ana())), 'in_collection|1', 'said again, the guest is not told twice');
insert into public.commerce_debt_payments (id, commerce_account_id, paid_by, payer_id, debt_cents, fee_cents, currency, livemode)
values (pg_temp.id('de7131'), pg_temp.account(), 'owner', pg_temp.owner(), 44000, 0, 'mxn', false);
select pg_temp.stripe_says();
select is(concat_ws('~', pg_temp.pay(1, pg_temp.ana()), pg_temp.holds(pg_temp.ana())), 'not_settled~0|0|22000', 'nor while the money is not available');
select is((select available_on from public.commerce_refund_facts(false, pg_temp.ana())),
  (public.commerce_debt_state(pg_temp.account()) -> 'payment' ->> 'available_on')::timestamptz, 'the date is the payment''s own');
select is(concat_ws('|', pg_temp.told('refund_funded', pg_temp.ana()), pg_temp.told('refund_funded', pg_temp.beto())), '1|1', 'each guest hears that the place paid');
select is(pg_temp.lost(), false, 'and what was given up is not lost any more');
select pg_temp.available();
select is(pg_temp.told('refund_funded', pg_temp.ana()), 1, 'once');
select is(pg_temp.facts(pg_temp.ana()), 't|22000|settled|true', 'a guest reads their own refund, and no other');
select is((select count(*)::int from public.commerce_refund_facts(true)), 0, 'the other mode holds none of it');
select is((select count(*)::int from public.commerce_refund_facts(false) where commerce_account_id = pg_temp.account()), 2, 'staff read every one');
-- MESITA-8053: the place's owner reads one account's, and no other account's.
select is((select count(*)::int from public.commerce_refund_facts(false, p_commerce_account_id => pg_temp.account())), 2, 'one account reads its own two');
select is((select count(*)::int from public.commerce_refund_facts(false, p_commerce_account_id => '00000000-0000-4000-8000-0000000000ff')), 0, 'and another account reads none of them');

-- ━━━ What refuses ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(false);
select is(pg_temp.pay(1, pg_temp.ana()), 'not_available', 'the flag is off: nothing is sent');
select pg_temp.flag(true);
select is(concat_ws('|', pg_temp.pay(1, pg_temp.ana(), 22001), pg_temp.pay(1, pg_temp.ana(), p_currency => 'usd')), 'changed|changed', 'only the row''s amount and currency');
select is(pg_temp.pay(1, pg_temp.ana(), p_as => pg_temp.beto()), 'gone', 'only to its own guest');
select is(pg_temp.pay(1, pg_temp.ana(), p_live => true), 'gone', 'only in its own mode');
select is(pg_temp.pay(1, pg_temp.beto()), 'needs_bank', 'no bank account, nothing to send to');
select throws_ok($$select public.refund_payout_open(gen_random_uuid(), pg_temp.ana(), false, 'referral', array[pg_temp.refund(pg_temp.ana())], 22000, 'mxn', pg_temp.staff())$$,
  '22023', null, 'and it pays refunds only');
select is((select count(*)::int from public.payouts), 0, 'every refusal wrote nothing');

-- Ana reads ready; the restaurant's bank takes its payment back; then staff press.
select pg_temp.available('{"dispute": {"id": "dp_7131", "status": "open"}}');
select is(concat_ws('~', pg_temp.pay(1, pg_temp.ana()), pg_temp.facts(pg_temp.ana()), pg_temp.holds(pg_temp.ana()), (select count(*) from public.payouts)),
  'not_settled~t|22000|payment_due|true~0|0|22000~0', 'a dispute between ready and Pay: nothing is sent, and the refund waits again');
select pg_temp.stripe_says('{"dispute": {"id": "dp_7131", "status": "won"}}');
select is(concat_ws('~', pg_temp.available('{"dispute": {"id": "dp_7131", "status": "won"}}'), pg_temp.told('refund_funded', pg_temp.ana())), 'settled~1',
  'won, it is ready again, and the guest is not told twice');

-- ━━━ Paid once ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.pay(1, pg_temp.ana()), 'opened|sending|22000', 'one press opens one payout');
select is((select payout_id from public.commerce_refunds where id = pg_temp.refund(pg_temp.ana())), pg_temp.payout(1), 'and the refund names it');
select is(concat_ws('~', pg_temp.pay(1, pg_temp.ana()), pg_temp.pay(2, pg_temp.ana())), 'joined|sending|22000~taken|sending|22000',
  'the same press, or another, answers that payout');
select throws_ok($$update public.commerce_refunds set payout_id = null where id = pg_temp.refund(pg_temp.ana())$$, '23514', null, 'a payout on its way is never unlinked');
-- The place's bank takes its payment back, then Ana's bank her voucher.
select pg_temp.stripe_says('{"refunded_cents": 44000}');
select throws_ok($$update public.commerce_refunds set amount_cents = 1 where id = pg_temp.refund(pg_temp.ana())$$, '23514', null, 'nor does its amount change');
select public.wallet_refund_purchase(pg_temp.id('1c7131'), 20000, 'refund');
select is(pg_temp.holds(pg_temp.ana()), '0|0|22000', 'whatever moves later: what was sent is what was owed');
select pg_temp.moves(1, 'posted');
select is(concat_ws('~', pg_temp.facts(pg_temp.ana()), pg_temp.told('refund_paid', pg_temp.ana())), 't|22000|payment_due|true|posted~1',
  'paid stays paid while the place owes again, and the guest is told');
select is(pg_temp.pay(3, pg_temp.ana()), 'taken|posted|22000', 'and is never paid again');

-- ━━━ A payout that comes back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.moves(1, 'needs_bank');
select is(concat_ws('|', pg_temp.told('refund_returned', pg_temp.ana()), pg_temp.told('refund_paid', pg_temp.ana())), '1|1', 'the guest is told it came back');
-- Nothing of it was received, so it follows her credit again: her bank
-- already gave her MX$200 back.
select public.commerce_account_debt_sync(pg_temp.account());
select is(pg_temp.holds(pg_temp.ana()), '0|0|0', 'a guest her own bank paid back is not owed it twice');
select pg_temp.account_is('clearing');
select pg_temp.account_is('settled');
select is(concat_ws('~', pg_temp.pay(4, pg_temp.ana()), coalesce(pg_temp.facts(pg_temp.ana()), 'none')), 'taken|needs_bank|22000~none', 'an empty refund is no ticket');

-- Beto adds his bank account; his first payout fails and is paid again.
insert into public.payees (id, consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.id('b0f7131'), pg_temp.beto(), false, 'acct_7131b', 'bank_2', true);
select is(pg_temp.pay(5, pg_temp.beto()), 'opened|sending|22000', 'Beto is paid');
select pg_temp.moves(5, 'posted');
select pg_temp.moves(5, 'needs_bank');
select pg_temp.moves(5, 'canceled');
update public.payees set stripe_payout_method_id = 'bank_3', bank_changed_at = now() where consumer_id = pg_temp.beto();
select is(pg_temp.told('bank_changed', pg_temp.beto()), 1, 'a guest hears that their bank account changed');
select is(pg_temp.pay(6, pg_temp.beto()), 'opened|sending|22000', 'a returned payout is payable again');
select is((select payout_id from public.commerce_refunds where id = pg_temp.refund(pg_temp.beto())), pg_temp.payout(6), 'by the new one');

-- ━━━ The next account at the same place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.moves(6, 'needs_bank');
select public.commerce_account_open(pg_temp.p1(), pg_temp.staff(), 'reopened');
select pg_temp.sign();
select is(pg_temp.holds(pg_temp.beto()), '0|0|22000', 'credit of the ended account is not spendable at the new one');
select is(
  (select concat_ws('|', public.wallet_place_outstanding(pg_temp.p1(), 'mxn', false),
                    (select count(*) from public.wallet_balances(pg_temp.beto(), false) where place_id = pg_temp.p1()))),
  '0|0', 'and shows in no balance there');

-- ━━━ Another restaurant ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Ana also held MX$220 at a second place, whose account ended and owes it.
create function pg_temp.p2() returns uuid language sql immutable as $$ select pg_temp.id('27131'); $$;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  (pg_temp.p2(), 'mesita-7131-two', 'active', 'generating', 'MXN', 'Refund Probe Two', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.p2(), pg_temp.owner(), 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.p2(), 'acct_test_7131b', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
select pg_temp.p2(), livemode, gen_random_uuid(), usd_cents, currency, fx_rate, fx_date, fx_source, local_cents,
       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, signed_at, decided_at
  from public.place_credit_lines where place_id = pg_temp.p1() order by created_at limit 1;
select public.loyalty_cards_contract_resign(pg_temp.p2(), 'mxn', pg_temp.owner(), 'x@example.com', 'owner',
  (select version from public.credit_account_terms order by seq desc limit 1),
  (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null);
update public.place_settings set voucher_200 = true, prepayments = true where place_id = pg_temp.p2();
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.id('3c7131'), pg_temp.ana(), pg_temp.p2(), 20000, 'mxn', 'open', 'acct_test_7131b', 'voucher_200', 2000, 0, 'cs_test_3c7131');
select public.wallet_credit_purchase(pg_temp.id('3c7131'), 'pi_test_3c7131', now() - interval '200 days', now() - interval '200 days');
create function pg_temp.account2() returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = pg_temp.p2() and number = 1; $$;
select public.commerce_account_terminate(pg_temp.p2(), pg_temp.account2(), 22000, false, pg_temp.owner(), 'owner', null);
create function pg_temp.pay2(p_press integer) returns text language sql as $$
  select coalesce(r ->> 'code', concat_ws('|', r ->> 'result', r -> 'payout' ->> 'status', r -> 'payout' ->> 'amount_cents'))
    from (select public.refund_payout_open(pg_temp.id('d00' || p_press), pg_temp.ana(), false, 'refund',
            array(select id from public.commerce_refunds where commerce_account_id = pg_temp.account2()), 22000, 'mxn', pg_temp.staff()) r) x; $$;
select is((select concat_ws('|', a.status, b.status) from public.commerce_accounts a, public.commerce_accounts b
            where a.id = pg_temp.account() and b.id = pg_temp.account2()), 'settled|payment_due', 'one restaurant has paid, the other owes');
select is(pg_temp.pay2(7), 'not_settled', 'what the first one paid never pays the guest of the second');
update public.commerce_accounts set status = 'clearing' where id = pg_temp.account2();
update public.commerce_accounts set status = 'settled', settled_at = now() where id = pg_temp.account2();
select is(pg_temp.pay2(7), 'opened|sending|22000', 'its own payment does');

select * from finish();
rollback;
