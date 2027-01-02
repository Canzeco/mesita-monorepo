-- MESITA-7128 — the place pays its debt to Mesita. Money only:
--   · the total leaves Mesita the whole debt after Stripe's fee;
--   · one live payment per account, whoever taps and however often;
--   · a payment of another amount, or of a debt that grew, never settles it;
--   · any event, twice or late, gives the same end; settled only when Stripe
--     says the money is available;
--   · a refund or a dispute, after settled too, brings the debt back, a won
--     dispute takes it away, and a refund already sent keeps its amount;
--   · a transfer is the whole debt or nothing;
--   · the flag, the owner, test and live.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(48);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select pg_temp.id('a7128'); $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select pg_temp.id('b7128'); $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('c7128'); $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select pg_temp.id('d7128'); $$;
create function pg_temp.p1() returns uuid language sql immutable as $$ select pg_temp.id('17128'); $$;

insert into auth.users (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff()]) x;
insert into public.consumers (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff()]) x
  on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  (pg_temp.p1(), 'mesita-7128-one', 'active', 'generating', 'MXN', 'Debt Probe', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.p1(), pg_temp.owner(), 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.p1(), 'acct_test_7128', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values (pg_temp.p1(), false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');
select public.loyalty_cards_contract_resign(pg_temp.p1(), 'mxn', pg_temp.owner(), 'x@example.com', 'owner',
  (select version from public.credit_account_terms order by seq desc limit 1),
  (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null);
update public.place_settings set voucher_200 = true, prepayments = true where place_id = pg_temp.p1();

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('commerce_terminate', p_on) where id = 1; $$;
create function pg_temp.rate(p_on date) returns void language sql as $$
  delete from public.fx_daily_rates where quote = 'MXN';
  insert into public.fx_daily_rates (rate_date, base, quote, rate, source) values (p_on, 'USD', 'MXN', 18, 'ecb'); $$;
-- A paid MX$200 voucher with its MX$20: MX$220 owed to its guest.
create function pg_temp.credit(p_id uuid, p_guest uuid, p_opened boolean default true) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p_id, p_guest, pg_temp.p1(), 20000, 'mxn', 'open', 'acct_test_7128', 'voucher_200', 2000, 0, 'cs_test_' || p_id);
  if p_opened then
    perform public.wallet_credit_purchase(p_id, 'pi_test_' || p_id, now() - interval '200 days', now() - interval '200 days');
  else
    update public.wallet_purchases set status = 'failed' where id = p_id;
  end if;
end $$;
create function pg_temp.account() returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = pg_temp.p1() and number = 1; $$;
create function pg_temp.code(r jsonb) returns text language sql as $$ select coalesce(r ->> 'code', r ->> 'result', r ->> 'status'); $$;
create function pg_temp.start(p_payer uuid default pg_temp.owner(), p_by text default 'owner', p_live boolean default false) returns jsonb
 language sql as $$ select public.commerce_debt_payment_open(pg_temp.p1(), pg_temp.account(), p_by, p_payer, p_live, 1000); $$;
-- The account, its debt and the sum of its refunds.
create function pg_temp.debt() returns text language sql as $$
  select concat_ws('|', a.status, a.owed_cents, (select sum(r.amount_cents) from public.commerce_refunds r where r.commerce_account_id = a.id))
    from public.commerce_accounts a where a.id = pg_temp.account(); $$;
-- Payments by a name of this test.
create temp table named (name text primary key, id uuid not null);
create function pg_temp.opened(p_name text) returns text language plpgsql as $$
declare r jsonb := pg_temp.start(); v uuid := (r -> 'payment' ->> 'id')::uuid;
begin
  if r ->> 'result' is distinct from 'opened' then return pg_temp.code(r); end if;
  insert into named values (p_name, v);
  perform public.commerce_debt_payment_session(v, 'cs_debt_' || p_name);
  return 'opened';
end $$;
-- What Stripe answers for one: paid in full, the money not available yet,
-- with whatever the case changes.
create function pg_temp.says(p_name text, p_more jsonb default '{}'::jsonb) returns text language plpgsql as $$
declare p public.commerce_debt_payments; r jsonb;
begin
  select x.* into p from public.commerce_debt_payments x join named n on n.id = x.id where n.name = p_name;
  r := public.commerce_debt_payment_sync(p.id, jsonb_build_object(
    'session_id', 'cs_debt_' || p_name, 'session', 'complete', 'paid', true, 'amount_cents', p.total_cents, 'currency', 'mxn',
    'livemode', false, 'payment_intent', 'pi_debt_' || p_name, 'charge', 'ch_debt_' || p_name, 'refunded_cents', 0, 'dispute', null,
    'balance', jsonb_build_object('available', false, 'available_on', '2027-02-10T00:00:00Z', 'currency', 'usd',
                                  'amount_cents', 1324, 'fee_cents', 102, 'rate', 0.0555556)) || p_more);
  return concat_ws('|', r ->> 'status', r ->> 'review_reason', r ->> 'account_status', r ->> 'changed');
end $$;
create function pg_temp.available() returns jsonb language sql as $$
  select jsonb_build_object('balance', jsonb_build_object('available', true, 'available_on', '2027-02-10T00:00:00Z', 'currency', 'usd',
                                                          'amount_cents', 1324, 'fee_cents', 102, 'rate', 0.0555556)); $$;
create function pg_temp.dispute(p_id text, p_status text) returns jsonb language sql as $$
  select jsonb_build_object('dispute', jsonb_build_object('id', p_id, 'status', p_status)); $$;
create function pg_temp.transfer(p_cents bigint, p_reference text default 'SPEI 1', p_note text default 'Seen in the bank', p_live boolean default false)
 returns text language sql as $$
  select concat_ws('|', coalesce(r ->> 'code', r ->> 'status'), r ->> 'already', r ->> 'owed_cents')
    from (select public.commerce_debt_transfer_record(pg_temp.p1(), pg_temp.account(), p_cents, p_reference, p_note, p_live, pg_temp.staff()) r) x; $$;
create function pg_temp.findings(p_key text) returns integer language sql as $$
  select count(*)::int from public.wallet_reconcile_findings where check_key = p_key; $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.commerce_debt_payments'::regclass, 'public.commerce_debt_config'::regclass))
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('commerce_debt_payments', 'commerce_debt_config'))
    and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p,
                                  unnest(array['public.commerce_debt_payments', 'public.commerce_debt_config']) t
                     where has_table_privilege(r, t, p)),
  'no client role reads or writes a debt payment');
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r, pg_proc f
     where f.pronamespace = 'public'::regnamespace and f.proname like 'commerce\_debt\_%' and has_function_privilege(r, f.oid, 'EXECUTE'))
    and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'commerce\_debt\_%') = 6,
  'nor runs any of the six functions');

-- ━━━ What refuses ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.credit(pg_temp.id('1c7128'), pg_temp.ana());
select pg_temp.credit(pg_temp.id('2c7128'), pg_temp.beto(), false);
select pg_temp.flag(true);
select pg_temp.rate(current_date);
select is(pg_temp.code(pg_temp.start()), 'not_ended', 'an open account has nothing to pay');
select public.commerce_account_terminate(pg_temp.p1(), pg_temp.account(), 22000, false, pg_temp.owner(), 'owner', null);
select is(pg_temp.debt(), 'payment_due|22000|22000', 'MX$220 owed');
select pg_temp.flag(false);
select is(concat_ws('|', pg_temp.code(pg_temp.start()), pg_temp.transfer(22000)), 'not_available|not_available', 'the flag is off: nothing opens, nothing is recorded');
select pg_temp.flag(true);
select is(pg_temp.code(pg_temp.start(pg_temp.ana())), 'owner_only', 'a guest is not the owner');
select is(concat_ws('|', pg_temp.code(pg_temp.start(pg_temp.owner(), 'owner', true)), pg_temp.transfer(22000, p_live => true)), 'other_mode|other_mode',
  'a test debt is never paid with live money');
select pg_temp.rate(current_date - 6);
select is(pg_temp.code(pg_temp.start()), 'fx_unavailable', 'no rate of these days, no guess');
select pg_temp.rate(current_date);
update public.commerce_debt_config set fee_bps = null, fee_fixed_cents = null, fee_fixed_currency = null, fee_source = null, fee_read_on = null where currency = 'mxn';
select is(pg_temp.code(pg_temp.start()), 'fee_not_set', 'no price of Stripe''s, no card payment');
update public.commerce_debt_config set fee_bps = 540, fee_fixed_cents = 30, fee_fixed_currency = 'usd', fee_source = 'x', fee_read_on = current_date where currency = 'mxn';
select is((select count(*)::int from public.commerce_debt_payments), 0, 'every refusal wrote nothing');

-- ━━━ The total ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select concat_ws('|', q ->> 'debt_cents', q ->> 'fee_cents', q ->> 'total_cents') from (select internal.commerce_debt_quote(22000, 'mxn', 1000) q) x),
  '22000|1827|23827', 'MX$220 is MX$238.27 by card');
select is(
  (select count(*)::int from generate_series(1000, 5000000, 4999) d, lateral (select internal.commerce_debt_quote(d, 'mxn', 0) q) x
    where (q ->> 'total_cents')::bigint - ceil((q ->> 'total_cents')::bigint * 0.054) - 540 < d
       or (q ->> 'total_cents')::bigint - 1 - ceil(((q ->> 'total_cents')::bigint - 1) * 0.054) - 540 >= d),
  0, 'at any debt the total leaves it whole after the fee, and adds nothing more');
select is(internal.commerce_debt_quote(100, 'mxn', 1000) ->> 'code', 'below_minimum', 'a debt too small for a card says so');
select is(internal.commerce_debt_quote(99000000, 'mxn', 1000) ->> 'code', 'above_maximum', 'and one too big');

-- ━━━ One live payment ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into named select 'a', (pg_temp.start() -> 'payment' ->> 'id')::uuid;
select is(pg_temp.code(pg_temp.start()), 'in_progress', 'a second tap waits for the first''s Checkout');
select ok((select public.commerce_debt_payment_session(id, 'cs_debt_a') from named), 'its Checkout is named');
select ok((select not public.commerce_debt_payment_session(id, 'cs_other') from named), 'once');
select is((select concat_ws('|', r ->> 'result', (r -> 'payment' ->> 'id')::uuid = (select id from named)) from (select pg_temp.start() r) x),
  'resume|t', 'a later tap gets the same Checkout back');
select is(pg_temp.code(pg_temp.start(pg_temp.beto(), 'guarantor')), 'bad_request', 'nobody but the owner pays (MESITA-8238)');
select throws_ok($$insert into public.commerce_debt_payments (commerce_account_id, paid_by, payer_id, debt_cents, fee_cents, currency, livemode)
  values (pg_temp.account(), 'owner', pg_temp.owner(), 22000, 0, 'mxn', false)$$, '23505', null, 'the table itself holds one');
select is(pg_temp.transfer(22000), 'payment_open', 'no transfer is recorded while a Checkout waits');

-- ━━━ Money that does not settle it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.says('a', '{"amount_cents": 20000}'), 'needs_review|amount_mismatch|payment_due|true', 'another amount never settles');
select is(concat_ws('|', pg_temp.code(pg_temp.start()), pg_temp.transfer(22000), pg_temp.findings('commerce_debt_review')),
  'payment_in_review|payment_in_review|1', 'nothing more is taken until staff look at it');
select is(pg_temp.says('a', '{"amount_cents": 20000, "refunded_cents": 20000}'), 'refunded|payment_due|true', 'staff send it back');
select is(pg_temp.opened('b'), 'opened', 'and it can be paid again');
-- The voucher that failed was charged after all: the debt is MX$440 now.
select public.wallet_credit_purchase(pg_temp.id('2c7128'), 'pi_test_late_7128', now(), now());
select is(pg_temp.code(pg_temp.start()), 'replace', 'a debt that moved needs another Checkout');
select is(pg_temp.says('b'), 'needs_review|debt_rose|payment_due|true', 'a payment of the old debt never settles the new one');
select is(pg_temp.says('b', '{"refunded_cents": 23827}'), 'refunded|payment_due|true', 'it goes back too');
select is(pg_temp.opened('c'), 'opened', 'the whole debt of now');
select is(pg_temp.says('c', '{"paid": false, "session": "expired"}'), 'expired|payment_due|true', 'a Checkout nobody paid ends, and the debt stays');

-- ━━━ Paid, and only then settled ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.opened('d');
select pg_temp.flag(false);
select is(pg_temp.says('d'), 'clearing|clearing|true', 'money taken is finished with the flag off');
select is(concat_ws('~', pg_temp.says('d'), pg_temp.says('d')), 'clearing|clearing|false~clearing|clearing|false', 'the same event again changes nothing');
select is(
  (select concat_ws('|', s -> 'payment' ->> 'status', (s -> 'payment' ->> 'available_on')::timestamptz = '2027-02-10T00:00:00Z', s ->> 'quote')
     from (select public.commerce_debt_state(pg_temp.account()) s) x),
  'clearing|t', 'the day Stripe gave is what the screens read, and nothing is left to pay');
select pg_temp.flag(true);
select is(concat_ws('|', pg_temp.code(pg_temp.start()), pg_temp.transfer(44000)), 'already_paid|already_paid', 'it is not paid twice');
select is(pg_temp.says('d', pg_temp.available()), 'settled|settled|true', 'available at Stripe: settled');

-- ━━━ Money that goes back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Ana's refund was sent.
insert into public.payees (id, consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready)
values (pg_temp.id('f7128'), pg_temp.ana(), false, 'acct_7128a', 'bank_1', true);
insert into public.payouts (id, request_id, payee_id, livemode, kind, pays, amount_cents, currency, financial_account, stripe_payout_method_id, pressed_by)
select pg_temp.id('e7128'), gen_random_uuid(), pg_temp.id('f7128'), false, 'refund', array[r.id], r.amount_cents, 'mxn', 'fa_1', 'bank_1', pg_temp.staff()
  from public.commerce_refunds r where r.consumer_id = pg_temp.ana();
update public.commerce_refunds set payout_id = pg_temp.id('e7128') where consumer_id = pg_temp.ana();

select is(pg_temp.says('d', pg_temp.available() || pg_temp.dispute('dp_1', 'watch')), 'settled|settled|false', 'a bank that only asks moves nothing');
select is(pg_temp.says('d', pg_temp.available() || pg_temp.dispute('dp_1', 'open')), 'disputed|payment_due|true', 'a dispute after settled brings the debt back');
select is(pg_temp.says('d', pg_temp.available()), 'disputed|payment_due|false', 'an answer read before the dispute does not undo it');
-- Ana's own bank gives her voucher back, after her refund was sent.
select public.wallet_refund_purchase(pg_temp.id('1c7128'), 20000, 'refund');
select is(pg_temp.debt(), 'payment_due|44000|44000', 'a refund already sent keeps its amount, and its part of the debt');
select is(pg_temp.says('d', pg_temp.dispute('dp_1', 'won')), 'clearing|clearing|true', 'won: the money is on its way back');
select is(concat_ws('~', pg_temp.says('d', pg_temp.available() || pg_temp.dispute('dp_1', 'won')), pg_temp.says('d', pg_temp.available() || pg_temp.dispute('dp_1', 'open'))),
  'settled|settled|true~settled|settled|false', 'it is here: settled again, and a late event of the dispute changes nothing');
select is(pg_temp.says('d', pg_temp.available() || '{"refunded_cents": 100}'), 'needs_review|part_refunded|payment_due|true',
  'part of it sent back leaves the debt unpaid, and staff to look');
select is(pg_temp.says('d', pg_temp.available() || '{"refunded_cents": 9999999}'), 'refunded|payment_due|true', 'all of it sent back: the place owes again');
select throws_ok($$update public.commerce_debt_payments set debt_cents = 1 where id = (select id from named where name = 'd')$$, '23514', null,
  'what a payment was for never changes');

-- ━━━ A transfer ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(concat_ws('~', pg_temp.transfer(43999), pg_temp.transfer(44000, ' '), pg_temp.transfer(44000, 'SPEI 1', '')),
  'amount_mismatch|44000~reference_required~note_required', 'the whole debt, a reference and a note');
select is(pg_temp.transfer(44000), 'settled|false', 'staff saw the money: settled at once');
select is(concat_ws('~', pg_temp.transfer(44000), pg_temp.transfer(44000, 'SPEI 2')), 'settled|true~already_paid', 'the same transfer twice is one, another is refused');
select throws_ok($$update public.commerce_accounts set status = 'payment_due', settled_at = null where id = pg_temp.account()$$, '23514', null,
  'a settled account whose payment stands never goes back');

select * from finish();
rollback;
