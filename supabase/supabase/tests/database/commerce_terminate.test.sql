-- MESITA-7124 — ending a place's Commerce account. Money only:
--   · what each guest is owed is their balance, a pending bonus and their gift
--     links included; the refunds sum to the debt and to the confirmed amount;
--   · nothing sells, spends, signs, bids or opens a bill on it afterwards;
--   · a second end writes nothing, and an ended account never reopens;
--   · an amount that moved, money in flight and an owner who is not one refuse;
--   · money that moves later keeps refunds = debt while it is unpaid, and
--     changes neither once it is paid;
--   · two accounts of one place never mix.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(47);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select pg_temp.id('a7124'); $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select pg_temp.id('b7124'); $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('c7124'); $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select pg_temp.id('d7124'); $$;
create function pg_temp.editor() returns uuid language sql immutable as $$ select pg_temp.id('e7124'); $$;
create function pg_temp.p1() returns uuid language sql immutable as $$ select pg_temp.id('17124'); $$;
create function pg_temp.p2() returns uuid language sql immutable as $$ select pg_temp.id('27124'); $$;

insert into auth.users (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff(), pg_temp.editor()]) x;
insert into public.consumers (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff(), pg_temp.editor()]) x
  on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status) values
  (pg_temp.p1(), 'mesita-7124-one', 'active', 'generating', 'MXN', 'Terminate Probe', 'OPERATIONAL'),
  (pg_temp.p2(), 'mesita-7124-two', 'active', 'generating', 'MXN', 'Terminate Probe Two', 'OPERATIONAL');
insert into public.place_members (place_id, consumer_id, role, method) values
  (pg_temp.p1(), pg_temp.owner(), 'owner', 'review'), (pg_temp.p1(), pg_temp.editor(), 'editor', 'invite');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.p1(), 'acct_test_7124', false, true);

create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('commerce_terminate', p_on) where id = 1; $$;
create function pg_temp.line(p_place uuid) returns void language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at, decided_at)
  values (p_place, false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'approved', now() - interval '2 days', now() - interval '2 days'); $$;
create function pg_temp.sign(p_place uuid) returns uuid language sql as $$
  select public.loyalty_cards_contract_resign(p_place, 'mxn', pg_temp.owner(), 'x@example.com', 'owner',
    (select version from public.credit_account_terms order by seq desc limit 1),
    (select sha256 from public.credit_account_terms order by seq desc limit 1), null, null); $$;
-- A paid MX$200 voucher with its MX$20. `p_paid` ago: just now leaves the bonus
-- pending; long ago makes all of it giftable.
create function pg_temp.credit(p_id uuid, p_guest uuid, p_place uuid, p_paid interval) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p_id, p_guest, p_place, 20000, 'mxn', 'open', 'acct_test_7124', 'voucher_200', 2000, 0, 'cs_test_' || p_id);
  perform public.wallet_credit_purchase(p_id, 'pi_test_' || p_id, now() - p_paid, now() - p_paid);
  if p_paid > interval '1 day' then
    update public.wallet_purchases set paid_at = now() - p_paid where id = p_id;
  end if;
end $$;
create function pg_temp.account(p_number integer) returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = pg_temp.p1() and number = p_number; $$;
create function pg_temp.terminate(p_expected bigint, p_by uuid default pg_temp.owner(), p_role text default 'owner',
                                  p_note text default null, p_number integer default 1) returns jsonb language sql as $$
  select public.commerce_account_terminate(pg_temp.p1(), pg_temp.account(p_number), p_expected, false, p_by, p_role, p_note); $$;
create function pg_temp.code(r jsonb) returns text language sql as $$ select coalesce(r ->> 'code', r ->> 'status'); $$;
create function pg_temp.debt(p_number integer default 1) returns text language sql as $$
  select concat_ws('|', a.status, a.owed_cents, (select sum(r.amount_cents) from public.commerce_refunds r where r.commerce_account_id = a.id))
    from public.commerce_accounts a where a.id = pg_temp.account(p_number); $$;
create function pg_temp.refund(p_guest uuid) returns bigint language sql as $$
  select amount_cents from public.commerce_refunds where commerce_account_id = pg_temp.account(1) and consumer_id is not distinct from p_guest; $$;
-- The commit-time check, now.
create function pg_temp.whole() returns void language plpgsql as $$
begin
  set constraints public.commerce_refunds_whole, public.commerce_accounts_refunds_whole immediate;
  set constraints public.commerce_refunds_whole, public.commerce_accounts_refunds_whole deferred;
end $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'public.commerce_refunds'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'commerce_refunds')
    and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
                     where has_table_privilege(r, 'public.commerce_refunds', p)),
  'no client role reads or writes a refund');
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r,
                  unnest(array['public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)',
                               'public.commerce_account_state(uuid, boolean)', 'public.commerce_account_debt_sync(uuid)']) f
     where has_function_privilege(r, f, 'EXECUTE')),
  'no client role ends an account or reads one');

-- ━━━ The money before the end ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.line(pg_temp.p1());
select pg_temp.sign(pg_temp.p1());
update public.place_settings set voucher_200 = true, prepayments = true where place_id = pg_temp.p1();
-- Ana: MX$220 all landed. Beto: MX$200 and a MX$20 bonus still pending.
select pg_temp.credit(pg_temp.id('1c7124'), pg_temp.ana(), pg_temp.p1(), interval '200 days');
select pg_temp.credit(pg_temp.id('2c7124'), pg_temp.beto(), pg_temp.p1(), interval '1 minute');
select pg_temp.credit(pg_temp.id('3c7124'), pg_temp.ana(), pg_temp.p2(), interval '200 days');
-- Ana sends MX$50 to a link, and MX$30 to another whose sender is then gone.
select public.wallet_send_credit(pg_temp.ana(), pg_temp.p1(), 5000, 'mxn', false, gen_random_uuid(), repeat('a', 64));
select public.wallet_send_credit(pg_temp.ana(), pg_temp.p1(), 3000, 'mxn', false, gen_random_uuid(), repeat('b', 64));
update public.wallet_gifts set sender_id = null where token_hash = repeat('b', 64);

create function pg_temp.state() returns jsonb language sql as $$ select public.commerce_account_state(pg_temp.p1(), false); $$;
select is(
  (select concat_ws('|', s ->> 'status', s ->> 'owed_cents', s ->> 'guests', s ->> 'gifts', s ->> 'bids', s ->> 'in_flight') from (select pg_temp.state() s) x),
  'open|44000|2|2|0', 'the read: MX$440 owed to 2 guests, the pending bonus and both links in it');

-- ━━━ What refuses ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(false);
select is(pg_temp.code(pg_temp.terminate(44000)), 'not_available', 'the flag is off: nothing ends');
select pg_temp.flag(true);
select is(pg_temp.code(pg_temp.terminate(43999)), 'amount_changed', 'not the amount that was confirmed');
select is(pg_temp.terminate(43999) ->> 'owed_cents', '44000', 'and it says the amount now');
select is(pg_temp.code(pg_temp.terminate(44000, pg_temp.editor())), 'owner_only', 'an editor is not the owner');
select is(pg_temp.code(pg_temp.terminate(44000, pg_temp.ana())), 'owner_only', 'nor is a guest');
select is(pg_temp.code(pg_temp.terminate(44000, pg_temp.staff(), 'staff')), 'note_required', 'staff say why');

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents)
values (pg_temp.id('4c7124'), pg_temp.beto(), pg_temp.p1(), 20000, 'mxn', 'open', 'acct_test_7124', 'voucher_200', 2000, 0);
select is(pg_temp.code(pg_temp.terminate(44000)), 'purchase_in_flight', 'a guest is paying for a voucher');
update public.wallet_purchases set status = 'needs_review' where id = pg_temp.id('4c7124');
select is(pg_temp.code(pg_temp.terminate(44000)), 'purchase_in_flight', 'a payment nobody could read yet');
update public.wallet_purchases set status = 'failed' where id = pg_temp.id('4c7124');

insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, quote, staff_key_hash, expires_at, bill_cents, tender, credit_cents, cash_cents, card_cents)
values (pg_temp.id('5c7124'), pg_temp.beto(), pg_temp.p1(), false, 'mxn', 'accepted', '{}'::jsonb, repeat('d', 64), now() + interval '5 minutes', 10000, 'cash', 0, 10000, 0);
select is(pg_temp.code(pg_temp.terminate(44000)), 'bill_in_flight', 'a guest is paying a bill');
update public.pay_bills set status = 'cancelled', ended_by = 'waiter' where id = pg_temp.id('5c7124');

insert into public.wallet_bids (id, consumer_id, request_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, card_pm_id)
select pg_temp.id(x.id), x.guest, gen_random_uuid(), false, 'mxn', 20000, 5000, 2000, 50, now() + interval '1 hour', 'pm_7124'
  from (values ('6c7124', pg_temp.beto()), ('7c7124', pg_temp.ana())) x(id, guest);
insert into public.wallet_bid_places (bid_id, place_id) values
  (pg_temp.id('6c7124'), pg_temp.p1()), (pg_temp.id('7c7124'), pg_temp.p1()), (pg_temp.id('7c7124'), pg_temp.p2());
update public.wallet_bids set status = 'accepting', accepted_place_id = pg_temp.p1(), accepted_at = now(), accepted_bonus_bps = 5000, bonus_cents = 10000
 where id = pg_temp.id('6c7124');
select is(pg_temp.code(pg_temp.terminate(44000)), 'bid_in_flight', 'a bid''s card is being charged');
update public.wallet_bids set status = 'live', accepted_place_id = null, accepted_at = null, accepted_bonus_bps = null, bonus_cents = null
 where id = pg_temp.id('6c7124');
select is(
  (select concat_ws('|', status, (select count(*) from public.commerce_refunds)) from public.commerce_accounts where id = pg_temp.account(1)),
  'open|0', 'every refusal wrote nothing');

-- ━━━ The end ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table ended as select pg_temp.terminate(44000) as r;
select is((select concat_ws('|', r ->> 'ok', r ->> 'already', r ->> 'status', r ->> 'owed_cents', r ->> 'guests', r ->> 'gifts', r ->> 'bids') from ended),
  'true|false|payment_due|44000|2|1|2', 'the owner ends it');
select lives_ok('select pg_temp.whole()', 'the refunds sum to the debt');
select is(pg_temp.debt(), 'payment_due|44000|44000', 'MX$440 owed, the sum of its refunds');
select is(concat_ws('|', pg_temp.refund(pg_temp.ana()), pg_temp.refund(pg_temp.beto()), pg_temp.refund(null)), '19000|22000|3000',
  'Ana her balance and the link that came back, Beto his pending bonus too, and the link with no sender stays owed');
select is((select concat_ws('|', status, terminated_role, terminated_by::text) from public.commerce_accounts where id = pg_temp.account(1)),
  'payment_due|owner|' || pg_temp.owner(), 'who ended it is on record');
select is((select string_agg(status, '|' order by token_hash) from public.wallet_gifts), 'taken_back|open', 'the link went back to Ana');
select is(
  (select string_agg(b.status || (select count(*) from public.wallet_bid_places k where k.bid_id = b.id), '|' order by b.id) from public.wallet_bids b),
  'expired1|live1', 'the bid sent only here ended; the other goes on without this place');
select is(
  (select string_agg(n.kind || ':' || (n.payload ->> 'amount_cents'), '|' order by n.kind, n.payload ->> 'amount_cents')
     from public.consumer_notifications n where n.kind in ('credit_locked', 'commerce_ended')),
  'commerce_ended:44000|credit_locked:19000|credit_locked:22000', 'each guest and the rest of the team are told once');

-- ━━━ Nothing moves on it any more ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select concat_ws('|', available_cents, spendable_cents) from public.wallet_balance(pg_temp.ana(), pg_temp.p1(), 'mxn', false)),
  '0|0', 'no credit to spend');
select is(
  (select public.wallet_open_purchase(jsonb_build_object(
    'consumer_id', pg_temp.beto(), 'place_id', pg_temp.p1(), 'amount_cents', 20000, 'bonus_cents', 2000, 'currency', 'mxn',
    'livemode', false, 'request_id', gen_random_uuid(), 'stripe_account_id', 'acct_test_7124', 'voucher', 'voucher_200',
    'application_fee_cents', 0), '[]'::jsonb, null) ->> 'code'),
  'place_cap', 'it sells no voucher');
select is((select public.wallet_bid_accept_open(pg_temp.id('7c7124'), pg_temp.p1(), 'acct_test_7124') ->> 'code'), 'not_found', 'it accepts no bid');
select is((select public.wallet_send_credit(pg_temp.ana(), pg_temp.p1(), 1000, 'mxn', false, gen_random_uuid(), repeat('c', 64)) ->> 'code'),
  'insufficient', 'nothing of it is sent');
select is((select public.wallet_claim_gift(repeat('b', 64), pg_temp.beto(), false) ->> 'code'), 'gone', 'a link of it gives nothing');
select throws_like('select pg_temp.sign(pg_temp.p1())', 'commerce_account_terminated%', 'it signs nothing');
select is(
  (select concat_ws('|', voucher_200, prepayments, admin_vouchers_off, admin_pay_off) from public.place_settings where place_id = pg_temp.p1()),
  'f|f|t|t', 'every sale is off, Pay Bill included');
select throws_like($$update public.place_settings set admin_pay_off = false where place_id = pg_temp.p1()$$,
  'commerce_account_terminated%', 'and nobody switches them back on');

-- ━━━ Once, and for good ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((select concat_ws('|', r ->> 'ok', r ->> 'already', r ->> 'owed_cents') from (select pg_temp.terminate(1, pg_temp.staff(), 'staff', 'again') r) x),
  'true|true|44000', 'a second end answers the first');
select is(
  concat_ws('|', pg_temp.debt(), (select terminated_role from public.commerce_accounts where id = pg_temp.account(1)),
            (select count(*) from public.consumer_notifications where kind in ('credit_locked', 'commerce_ended'))),
  'payment_due|44000|44000|owner|3', 'and writes nothing');
select throws_ok($$update public.commerce_accounts set status = 'open' where id = pg_temp.account(1)$$, '23514', null, 'it never reopens');
select throws_ok($$update public.commerce_refunds set consumer_id = pg_temp.beto() where consumer_id = pg_temp.ana()$$, '23514', null,
  'a refund never moves to another guest');
update public.commerce_refunds set amount_cents = amount_cents + 1 where consumer_id = pg_temp.ana();
select throws_ok('select pg_temp.whole()', '23514', null, 'refunds that do not sum to the debt never commit');
update public.commerce_refunds set amount_cents = amount_cents - 1 where consumer_id = pg_temp.ana();
select is((select public.place_archive(pg_temp.p1()) ->> 'code'), 'credit_account_signed', 'a place that signed is not deleted');

-- ━━━ Money that moves later ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Beto's bank gives his MX$200 back.
select public.wallet_refund_purchase(pg_temp.id('2c7124'), 20000, 'dispute_lost');
select is(concat_ws('|', pg_temp.debt(), pg_temp.refund(pg_temp.beto())), 'payment_due|22000|22000|0',
  'unpaid: the place owes less, and Beto is not paid twice');
-- The voucher that failed was charged after all.
select public.wallet_credit_purchase(pg_temp.id('4c7124'), 'pi_test_late_7124', now(), now());
select is(concat_ws('|', pg_temp.debt(), pg_temp.refund(pg_temp.beto())), 'payment_due|44000|44000|22000',
  'unpaid: a late charge is owed too');
update public.commerce_accounts set status = 'clearing' where id = pg_temp.account(1);
select public.wallet_refund_purchase(pg_temp.id('4c7124'), 20000, 'refund');
select is(concat_ws('|', pg_temp.debt(), pg_temp.refund(pg_temp.beto())), 'clearing|44000|44000|22000',
  'the place has paid: its refunds are fixed');
select is((select count(*)::int from public.wallet_reconcile_findings where check_key = 'commerce_late_money' and subject_id = pg_temp.account(1)), 1,
  'and staff get a finding');
select lives_ok('select pg_temp.whole()', 'through all of it the refunds sum to the debt');

-- ━━━ The next account ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.commerce_accounts set status = 'settled', settled_at = now() where id = pg_temp.account(1);
select is((select public.place_archive(pg_temp.p1()) ->> 'code'), 'credit_account_signed', 'paid in full, it still is not deleted');
select is((select public.commerce_account_open(pg_temp.p1(), pg_temp.staff(), 'reopened') ->> 'number'), '2', 'staff open account 2');
select is((select concat_ws('|', admin_vouchers_off, admin_pay_off) from public.place_settings where place_id = pg_temp.p1()), 'f|f',
  'and Mesita''s switches are on again');
select is((select concat_ws('|', s ->> 'number', s ->> 'owed_cents', s ->> 'guests') from (select pg_temp.state() s) x), '2|0|0',
  'account 2 owes nothing of account 1');
select is(pg_temp.code(pg_temp.terminate(0, pg_temp.staff(), 'staff', 'nothing here', 2)), 'not_signed', 'an account that signed nothing has nothing to end');
select pg_temp.sign(pg_temp.p1());
select is((select concat_ws('|', r ->> 'status', r ->> 'owed_cents') from (select pg_temp.terminate(0, pg_temp.staff(), 'staff', 'they asked', 2) r) x),
  'settled|0', 'one that signed and owes nothing settles at once');

select * from finish();
rollback;
