-- MESITA-4823 — waiter-led pay: the quote equals what is written, Accept
-- freezes the cashback (0 since MESITA-5145: Cashback off) and holds the credit, versions refuse stale answers,
-- nothing owed still takes both taps, releases free the credit.
begin;
create extension if not exists pgtap with schema public;
select plan(96);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4823'), ('00000000-0000-4000-8000-0000000b4823'), ('00000000-0000-4000-8000-0000000f4823');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a4823'), ('00000000-0000-4000-8000-0000000b4823');
insert into public.place_profiles (id, google_name) values
  ('00000000-0000-4000-8000-000000014823', 'Waiter Probe'), ('00000000-0000-4000-8000-000000024823', 'Other Probe');
insert into public.places (id, slug, state, content_state, currency) values
  ('00000000-0000-4000-8000-000000014823', 'mesita-4823-probe', 'active', 'generating', 'MXN'),
  ('00000000-0000-4000-8000-000000024823', 'mesita-4823-other', 'active', 'generating', 'MXN');
-- The second place has rates but no Credits Agreement yet: it earns nothing
-- (Discount is gone, MESITA-5076).
insert into public.place_cashback_settings (place_id, welcome_bps, returning_bps, small_bonus_bps) values
  ('00000000-0000-4000-8000-000000014823', 0, 1000, 2000),
  ('00000000-0000-4000-8000-000000024823', 0, 1000, 2000);
-- MESITA-5134: every place reads the package (cashback_defaults), so this
-- file sets it to 10% (Small +20%, within the ladder); the place rows above
-- are parked.
update public.cashback_defaults
   set returning_bps = 1000, small_bonus_bps = 2000, medium_bonus_bps = 2000, big_bonus_bps = 5000, welcome_bonus_bps = 5000
 where id;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000014823', '00000000-0000-4000-8000-0000000f4823', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000014823', 'acct_test_14823', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards).
-- MX$300 of credit at the first place: an earlier bill accepted before the
-- switch, its 10% frozen, still earns it.
insert into public.pay_tabs (id, place_id, consumer_id, token_hash, currency, livemode, expires_at, status, bill_cents, tip_cents,
                             paid_at, cash_bill_cents, cashback_bps)
values ('00000000-0000-4000-8000-0000000d4823', '00000000-0000-4000-8000-000000014823', '00000000-0000-4000-8000-0000000a4823',
        repeat('9', 64), 'mxn', false, now(), 'paid', 300000, 0, now() - interval '2 days', 300000, 1000);

select is((select sum(amount_cents)::int from public.wallet_entries where tab_id = '00000000-0000-4000-8000-0000000d4823'), 30000,
  'a bill accepted with a frozen rate still earns it, with Cashback off (MESITA-5145)');

create temp table t (k text primary key, v jsonb);
grant all on t to public;

-- ── The code ──
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000a4823', repeat('a', 64))->>'ok'), 'true', 'a code is set');
select is((public.pay_bill_open(repeat('e', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64))->>'code'), 'code_gone', 'an unknown code opens nothing');
insert into t select 'open', public.pay_bill_open(repeat('a', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64));
select is((select v->>'outcome' from t where k = 'open'), 'opened', 'the QR opens a bill session');
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000a4823', repeat('2', 64))->>'ok'), 'true', 'the code rotates');
select is((public.pay_bill_open(repeat('a', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64))->>'ok'), 'true', 'the previous QR works for five minutes');
select is((public.pay_bill_open(repeat('a', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64), now() + interval '301 seconds')->>'code'), 'code_gone', 'and then it does not');

-- ── Send and edit ──
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000024823', 0, 50000, 5000, repeat('c', 64))->>'code'), 'forbidden', 'another place never bills this session');
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 0, 0, 0, repeat('c', 64))->>'code'), 'amount_required', 'a bill needs an amount');
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 0, 50000, 5000, repeat('c', 64))->>'version'), '1', 'the bill is sent');
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 0, 50000, 5000, repeat('c', 64))->>'outcome'), 'replayed', 'the same send twice is one');
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 1, 60000, 6000, repeat('c', 64))->>'version'), '2', 'an edit is a new version');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('4', 64))->>'code'), 'quote_changed', 'the old version is not accepted');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-0000000b4823', 2, repeat('4', 64))->>'code'), 'gone', 'another guest never accepts it');
select is((select (quote->>'credit_cents')::int from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='open')), 30000, 'credits are used to the maximum');
select is((select (quote->>'cashback_cents')::int from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='open')), 0, 'Cashback is off in the MVP: the quote''s cashback is 0 (MESITA-5145)');

-- ── Accept ──
insert into t select 'acc', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-0000000a4823', 2, repeat('4', 64));
select is((select v->>'outcome' from t where k='acc'), 'accepted', 'the guest accepts');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-0000000a4823', 2, repeat('5', 64))->>'outcome'), 'replayed', 'a second Accept is the same one');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823', 'mxn', false) b), 0, 'Accept holds the credit');
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 2, 70000, 0, repeat('c', 64))->>'code'), 'accepted', 'an accepted bill is not edited');
select is((public.pay_bill_open(repeat('2', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('f', 64))->>'outcome'), 'accepted', 'a rescan finds the accepted bill');
select is((public.pay_bill_open(repeat('2', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('f', 64))->>'bill_id'), (select v->>'bill_id' from t where k='open'), 'the same bill');
-- The package changes meanwhile (an Admin save): the accepted bill is not touched.
update public.cashback_defaults set returning_bps = 500 where id;
select is((public.pay_guest_claim_confirm((select (v->>'attempt_id')::uuid from t where k='acc'), '00000000-0000-4000-8000-000000014823', repeat('c', 64))->>'outcome'), 'claimed', 'the waiter taps Received');
insert into t select 'close', public.pay_guest_close((select (v->>'attempt_id')::uuid from t where k='acc'));
select is((select v->>'outcome' from t where k='close'), 'closed', 'the bill is paid');
select is((select count(*)::int from public.wallet_entries where tab_id = (select (v->>'tab_id')::uuid from t where k='close') and kind = 'cashback'), 0, 'the bill accepted with Cashback off earns none (MESITA-5145)');
select is((select sum(amount_cents)::int from public.wallet_entries where consumer_id = '00000000-0000-4000-8000-0000000a4823' and kind = 'spend'), -30000, 'the credit is spent once');
select is((public.pay_guest_close((select (v->>'attempt_id')::uuid from t where k='acc'))->>'outcome'), 'already', 'Received twice moves nothing');

-- ── A refund takes the cashback back (MESITA-4831) ──
insert into t select 'ref', public.wallet_refund_outside((select payment_id from public.guest_pay_attempts where id = (select (v->>'attempt_id')::uuid from t where k='acc')));
select is((select v->>'status' from t where k='ref'), 'refunded', 'a cash bill refunds');
select is((select v->>'credit_refunded_cents' from t where k='ref'), '30000', 'its credits come back');
select is((select v->>'cashback_reversed_cents' from t where k='ref'), '0', 'and it earned no cashback to take back');
select is((select b.pending_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823', 'mxn', false) b), 0, 'the reversal lands with the Pending cashback');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823', 'mxn', false) b), 30000, 'and never eats other credit');

-- ── A second place, declined ──
insert into t select 'o2', public.pay_bill_open(repeat('2', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
select is((public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o2'), '00000000-0000-4000-8000-000000024823', 0, 50000, 0, repeat('d', 64))->>'version'), '1', 'a second place bills');
select is((select (quote->>'outside_cents')::int from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='o2')), 50000, 'the whole bill is paid outside: no discount');
select is((public.pay_bill_decline((select (v->>'bill_id')::uuid from t where k='o2'), '00000000-0000-4000-8000-0000000a4823', 1)->>'outcome'), 'declined', 'the guest declines');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o2'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('6', 64))->>'code'), 'declined', 'a declined bill is not accepted');
select is((public.pay_bill_decline((select (v->>'bill_id')::uuid from t where k='o2'), '00000000-0000-4000-8000-0000000a4823', 1, true)->>'ok'), 'true', 'Not my bill answers');

-- ── Nothing owed outside ──
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000e4823', '00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823',
        20000, 'mxn', 'open', 'acct_test_4823', 'voucher_200', 2000, 1000, 'cs_test_4823');
do $$ begin perform wallet_credit_purchase('00000000-0000-4000-8000-0000000e4823', 'pi_test_4823', now() - interval '1 minute', now() - interval '1 minute'); end $$;
select is((public.pay_bill_open(repeat('2', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64))->>'code'), 'code_gone', 'after Not my bill the old QR opens nothing');
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000a4823', repeat('7', 64))->>'ok'), 'true', 'a new QR');
insert into t select 'o3', public.pay_bill_open(repeat('7', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
-- Credits cover the bill but there is a tip: it waits for Received.
insert into t select 's3', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 0, 10000, 1000, repeat('d', 64));
insert into t select 'a3', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '1');
select is((select v->>'status' from t where k='a3'), 'due', 'credits never pay the tip: the waiter still collects it');
select is((public.pay_bill_open(null, (select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64))->>'code'), 'not_over', 'a live bill is not started over');
select is((public.pay_guest_claim_end((select (v->>'attempt_id')::uuid from t where k='a3'), 'cancelled', '00000000-0000-4000-8000-0000000a4823', null)->>'outcome'), 'claimed', 'the guest cancels before Received');
select is((public.pay_guest_finish_release((select (v->>'attempt_id')::uuid from t where k='a3'), 'cancelled')->>'outcome'), 'released', 'the bill is released');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823', 'mxn', false) b), 22000, 'the credit is free again');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '2')->>'code'), 'already_final', 'a released bill is over');
-- Nothing owed outside: both taps close it.
insert into t select 'o4', public.pay_bill_open(null, (select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 's4', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-000000024823', 0, 20000, 0, repeat('d', 64));
insert into t select 'a4', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '3');
select is((select v->>'status' from t where k='a4'), 'opening', 'credits cover everything and no tip: it still waits for the waiter (MESITA-4889)');
select is((public.pay_bill_receive((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-000000024823', 1, repeat('d', 64), null)->>'outcome'), 'paid', 'whose Receive closes it');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823', 'mxn', false) b), 2000, 'the credit is spent');
select is((select verified_key_hash from public.pay_tabs where id = (select tab_id from public.guest_pay_attempts where id = (select (v->>'attempt_id')::uuid from t where k='a4'))), repeat('d', 64), 'the waiter who received it is the one on record');
-- The offer changed between Send and Accept.
insert into t select 'o5', public.pay_bill_open(repeat('7', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 's5', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o5'), '00000000-0000-4000-8000-000000024823', 0, 10000, 0, repeat('d', 64));
-- MESITA-5145: a Prepay bought at the table settles; what was paid is
-- spendable at once, so the bill now uses more credit.
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000024823', '00000000-0000-4000-8000-0000000f4823', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000024823', 'acct_test_24823', false, true);
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, origin)
values ('00000000-0000-4000-8000-0000001e4823', '00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823',
        10000, 'mxn', 'open', 'acct_test_24823', 'voucher_200', 1000, 500, 'pay_bill');
do $$ begin perform wallet_credit_purchase('00000000-0000-4000-8000-0000001e4823', 'pi_test_4823_bill', null); end $$;
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o5'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '4')->>'code'), 'quote_changed', 'numbers that changed are shown again');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o5'), '00000000-0000-4000-8000-0000000a4823', 2, repeat('a', 63) || '4')->>'outcome'), 'accepted', 'and then accepted');
select ok(not has_table_privilege('authenticated', 'public.pay_bills', 'select'), 'guests never read pay_bills');
select ok(not has_function_privilege('authenticated', 'public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz)', 'execute'), 'guests never call accept');

-- ── The waiter code is tried only with a live QR, and counted (MESITA-4833) ──
insert into public.place_waiters (id, place_id, name, lookup_hash, code) values
  ('00000000-0000-4000-8000-0000000e4871', '00000000-0000-4000-8000-000000014823', 'Ana', repeat('c', 64), '012345'),
  ('00000000-0000-4000-8000-0000000f4871', '00000000-0000-4000-8000-000000024823', 'Luis', repeat('3', 64), '456789');
update public.pay_guest_codes set place_id = '00000000-0000-4000-8000-000000014823' where token_hash = repeat('7', 64);
insert into t select 'qr', public.pay_guest_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1');
-- ── The scan (MESITA-5464): no code; a live QR or a recent bill names the place ──
select is((public.pay_scan_place(repeat('e', 63) || '1', null)->>'code'), 'place_needed', 'a scan needs the QR opened on a place');
select is((public.pay_scan_place(repeat('e', 63) || '9', null)->>'code'), 'code_gone', 'a dead QR names nothing');
select is((public.pay_scan_place(null, gen_random_uuid())->>'code'), 'code_gone', 'nor an unknown bill');
select is((public.pay_scan_place(null, (select (v->>'bill_id')::uuid from t where k='o5'))->>'place_id'), '00000000-0000-4000-8000-000000024823', 'a bill names its place');
select ok(not has_function_privilege('authenticated', 'public.pay_scan_place(text, uuid, timestamptz)', 'execute'), 'guests never call the scan');
select ok(not has_function_privilege('anon', 'public.pay_scan_place(text, uuid, timestamptz)', 'execute'), 'nor does anyone signed out');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('a', 64), '012345')->>'code'), 'place_needed', 'a PIN is tried only in a place');
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1', p_place_id => '00000000-0000-4000-8000-000000014823')->>'ok'), 'true', 'the QR names it');
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1')->>'ok'), 'true', 'and keeps it when minted again');
select is((public.pay_scan_place(repeat('e', 63) || '1', null)->>'place_id'), '00000000-0000-4000-8000-000000014823', 'the scan names the QR''s place');
select is((public.waiter_code_try(repeat('e', 63) || '9', null, repeat('a', 64), '012345')->>'code'), 'code_gone', 'a code is not tried without a live QR');
select is((public.waiter_code_try(null, gen_random_uuid(), repeat('a', 64), '012345')->>'code'), 'code_gone', 'nor with an unknown bill');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('a', 64), '012345')->>'place_id'), '00000000-0000-4000-8000-000000014823', 'the right code names its place');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('a', 64), '012345')->>'waiter_id'), '00000000-0000-4000-8000-0000000e4871', 'and its waiter');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, md5('x') || md5('x'), '456789')->>'left'), '2', 'a wrong code says the tries left');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, md5('x') || md5('x'), '456789')->>'left'), '1', 'and counts down');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, md5('x') || md5('x'), '456789')->>'code'), 'ticket_closed', 'the third one closes the ticket (MESITA-4898)');
select ok((select closed_at is not null and expires_at <= now() from public.pay_guest_codes where consumer_id = '00000000-0000-4000-8000-0000000b4823'), 'its QR is dead');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('b', 64), '012345')->>'code'), 'code_gone', 'the right code no longer works on it');
select is((public.pay_guest_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1', p_place_id => '00000000-0000-4000-8000-000000014823')->>'ok'), 'true', 'a new QR');
select is((select wrong_codes from public.pay_guest_codes where consumer_id = '00000000-0000-4000-8000-0000000b4823'), 0, 'is a new ticket');
insert into public.place_charge_tries (place_id, kind, addr_hash) select null, 'guest', encode(sha256(convert_to('waiter-code-guest:00000000-0000-4000-8000-0000000b4823', 'UTF8')), 'hex') from generate_series(1, 12);
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('b', 64), '012345')->>'code'), 'locked', 'fifteen wrong codes lock a guest, from any address');
select is((public.waiter_code_try(repeat('7', 64), null, repeat('a', 64), '012345')->>'ok'), 'true', 'another guest at the same address is not');
select is((public.waiter_code_try(null, (select (v->>'bill_id')::uuid from t where k='o5'), repeat('b', 64), '999999')->>'code'), 'staff_only', 'a bill answers for its own place');
insert into public.place_charge_tries (place_id, kind, addr_hash, tried_at) select null, 'guest', encode(sha256(convert_to('waiter-code-guest:00000000-0000-4000-8000-0000000a4823', 'UTF8')), 'hex'), now() - interval '3 hours' from generate_series(1, 14);
select is((public.waiter_code_try(null, (select (v->>'bill_id')::uuid from t where k='o5'), repeat('b', 64), '456789')->>'code'), 'locked', 'fifteen wrong codes in a day lock a guest');
select is((public.waiter_code_try(repeat('e', 63) || '1', null, repeat('b', 64), '012345', now() + interval '9 minutes 59 seconds')->>'code'), 'locked', 'for ten minutes');
insert into public.place_charge_tries (place_id, kind, addr_hash) select null, 'staff', repeat('f', 64) from generate_series(1, 30);
select is((public.waiter_code_try(repeat('7', 64), null, repeat('f', 64), '012345')->>'code'), 'locked', 'thirty wrong codes lock an address');
-- ── 300 bills an hour per place, whatever the key ──
insert into public.pay_bills (consumer_id, place_id, livemode, currency, status, staff_key_hash, expires_at)
select '00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823', true, 'mxn', 'cancelled', repeat('0', 64), now() from generate_series(1, 300);
select is((public.pay_bill_open(repeat('e', 63) || '1', null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('9', 64))->>'code'), 'too_many', 'a place opens 300 bills an hour at most');
select ok(not has_function_privilege('authenticated', 'public.waiter_code_try(text, uuid, text, text, timestamptz)', 'execute'), 'guests never try a waiter code');
select ok(not has_function_privilege('anon', 'public.waiter_code_try(text, uuid, text, text, timestamptz)', 'execute'), 'nor does anyone else');

-- ── The bill as it is typed (MESITA-4883): display only ──
select is((public.pay_guest_draft_set(repeat('e', 63) || '1', 50000, 5000, 'tip')->>'ok'), 'true', 'a holder of the live QR writes the draft');
select is((select draft_bill_cents from public.pay_guest_codes where consumer_id = '00000000-0000-4000-8000-0000000b4823'), 50000, 'on that guest''s row');
select is((public.pay_guest_draft_set(repeat('0', 64), 1, 0, 'bill')->>'code'), 'code_gone', 'an unknown QR writes nothing');
select ok(not has_function_privilege('anon', 'public.pay_guest_draft_set(text, integer, integer, text, timestamptz)', 'execute'), 'clients never call it');

-- ── The tip has a waiter (MESITA-4871) ──
insert into public.consumers (id) select id from auth.users where id = '00000000-0000-4000-8000-0000000f4823';
insert into t select 'qw', public.pay_guest_code_set('00000000-0000-4000-8000-0000000f4823', repeat('6', 64));
insert into t select 'ow', public.pay_bill_open(repeat('6', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 'sw', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='ow'), '00000000-0000-4000-8000-000000024823', 0, 10000, 1500, repeat('d', 64), 15, now(), '00000000-0000-4000-8000-0000000f4871', 'Luis');
insert into t select 'aw', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='ow'), '00000000-0000-4000-8000-0000000f4823', 1, repeat('6', 63) || '1');
select is((select v->>'outcome' from t where k='aw'), 'accepted', 'the guest accepts Luis''s bill');
insert into t select 'cw', public.pay_guest_claim_confirm((select (v->>'attempt_id')::uuid from t where k='aw'), '00000000-0000-4000-8000-000000024823', repeat('d', 64), now());
insert into t select 'zw', public.pay_guest_close((select (v->>'attempt_id')::uuid from t where k='aw'), now());
select is((select waiter_name from public.pay_tabs where id = (select tab_id from public.guest_pay_attempts where id = (select (v->>'attempt_id')::uuid from t where k='aw'))), 'Luis', 'the paid visit keeps the waiter');
select ok(not has_table_privilege('authenticated', 'public.place_waiters', 'select'), 'clients never read waiters');

-- ── A place starts with one Staff code (MESITA-4904) ──
insert into public.place_profiles (id, google_name) values ('00000000-0000-4000-8000-000000034823', 'Staff Probe');
insert into public.places (id, slug, state, content_state, currency)
values ('00000000-0000-4000-8000-000000034823', 'mesita-4823-staff', 'active', 'generating', 'MXN');
insert into public.place_managers (place_id, consumer_id, method, expires_at, role)
values ('00000000-0000-4000-8000-000000034823', '00000000-0000-4000-8000-0000000a4823', 'review', 'infinity', 'owner');
select is((select count(*)::int from public.place_waiters where place_id = '00000000-0000-4000-8000-000000034823' and name = 'Staff' and code ~ '^[0-9]{6}$'), 1, 'an owner starts with one Staff code');
update public.place_managers set role = 'owner' where place_id = '00000000-0000-4000-8000-000000034823';
select is((select count(*)::int from public.place_waiters where place_id = '00000000-0000-4000-8000-000000034823'), 1, 'and only one');
-- MESITA-5218: many codes, one per waiter; a code is unique in its place.
select lives_ok($$insert into public.place_waiters (place_id, name, code, lookup_hash) select '00000000-0000-4000-8000-000000034823', 'Ana', case when code = '111222' then '111223' else '111222' end, repeat('9', 64) from public.place_waiters where place_id = '00000000-0000-4000-8000-000000034823'$$, 'a place holds a code per waiter');
select throws_ok($$insert into public.place_waiters (place_id, name, code, lookup_hash) select place_id, 'Luis', code, repeat('8', 64) from public.place_waiters where place_id = '00000000-0000-4000-8000-000000034823' and name = 'Ana'$$, '23505', null, 'never the same code twice in a place');
select public.pay_guest_code_set('00000000-0000-4000-8000-0000000f4823', repeat('5', 64), p_place_id => '00000000-0000-4000-8000-000000034823');
select ok(not has_function_privilege('authenticated', 'public.place_staff_code_start(uuid)', 'execute'), 'clients never make one');
select is((select count(*)::int from public.place_payment_settings where place_id = '00000000-0000-4000-8000-000000034823'), 0, 'it turns no payment on');

select * from finish();
rollback;
