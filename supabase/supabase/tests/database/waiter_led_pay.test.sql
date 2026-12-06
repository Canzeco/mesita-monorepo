-- MESITA-4823 — waiter-led pay: the quote equals what is written, Accept
-- freezes the cashback (0 since MESITA-5145: Cashback off) and holds the credit, versions refuse stale answers,
-- nothing owed still takes both taps, releases free the credit.
begin;
create extension if not exists pgtap with schema public;
select plan(69);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a4823'), ('00000000-0000-4000-8000-0000000b4823'), ('00000000-0000-4000-8000-0000000f4823');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a4823'), ('00000000-0000-4000-8000-0000000b4823');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014823', 'mesita-4823-probe', 'active', 'generating', 'MXN', 'Waiter Probe'),
  ('00000000-0000-4000-8000-000000024823', 'mesita-4823-other', 'active', 'generating', 'MXN', 'Other Probe');
update public.place_google set google_name = 'Waiter Probe' where place_id = '00000000-0000-4000-8000-000000014823';
update public.place_google set google_name = 'Other Probe' where place_id = '00000000-0000-4000-8000-000000024823';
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
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f4823') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000014823', '00000000-0000-4000-8000-0000000f4823', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000014823', 'acct_test_14823', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards).
-- MX$300 of credit at the first place: an earlier bill accepted before the
-- switch, its 10% frozen, still earns it.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, created_at, tender, credit_cents, cash_cents, card_cents,
                              held_at, cashback_line, cashback_bps)
values ('00000000-0000-4000-8000-0000000d4823', '00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823',
        false, 'mxn', 'accepted', 1, 300000, 0, '{}'::jsonb, repeat('9', 64), now() - interval '2 days', now() - interval '2 days',
        now() - interval '2 days', 'cash', 0, 300000, 0, now() - interval '2 days', 'returning', 1000);
select public.pay_bill_pay('00000000-0000-4000-8000-0000000d4823', now() - interval '2 days');

select is((select sum(amount_cents)::int from public.wallet_entries where bill_id = '00000000-0000-4000-8000-0000000d4823'), 30000,
  'a bill accepted with a frozen rate still earns it, with Cashback off (MESITA-5145)');

create temp table t (k text primary key, v jsonb);
grant all on t to public;

-- ── The code ──
select is((public.pay_code_set('00000000-0000-4000-8000-0000000a4823', repeat('a', 64))->>'ok'), 'true', 'a code is set');
select is((public.pay_bill_open(repeat('e', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64))->>'code'), 'code_gone', 'an unknown code opens nothing');
insert into t select 'open', public.pay_bill_open(repeat('a', 64), null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('c', 64));
select is((select v->>'outcome' from t where k = 'open'), 'opened', 'the QR opens a bill session');
select is((public.pay_code_set('00000000-0000-4000-8000-0000000a4823', repeat('2', 64))->>'ok'), 'true', 'the code rotates');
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
insert into t select 'close', public.pay_bill_receive((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 2, repeat('c', 64));
select is((select v->>'outcome' from t where k='close'), 'paid', 'the waiter taps Received');
select is((select status from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='open')), 'paid', 'the bill is paid');
select is((select count(*)::int from public.wallet_entries where bill_id = (select (v->>'bill_id')::uuid from t where k='open') and kind = 'cashback'), 0, 'the bill accepted with Cashback off earns none (MESITA-5145)');
select is((select sum(amount_cents)::int from public.wallet_entries where consumer_id = '00000000-0000-4000-8000-0000000a4823' and kind = 'spend'), -30000, 'the credit is spent once');
select is((public.pay_bill_receive((select (v->>'bill_id')::uuid from t where k='open'), '00000000-0000-4000-8000-000000014823', 2, repeat('c', 64))->>'outcome')
  || (select sum(amount_cents)::int from public.wallet_entries where consumer_id = '00000000-0000-4000-8000-0000000a4823' and kind = 'spend'), 'paid-30000', 'Received twice moves nothing');

-- ── A refund takes the cashback back (MESITA-4831) ──
insert into t select 'ref', public.wallet_refund_outside((select id from public.wallet_payments where bill_id = (select (v->>'bill_id')::uuid from t where k='open')));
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
select is((public.pay_code_set('00000000-0000-4000-8000-0000000a4823', repeat('7', 64))->>'ok'), 'true', 'a new QR');
insert into t select 'o3', public.pay_bill_open(repeat('7', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
-- Credits cover the bill but there is a tip: it waits for Received.
insert into t select 's3', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 0, 10000, 1000, repeat('d', 64));
insert into t select 'a3', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '1');
select is((select v->>'status' from t where k='a3'), 'due', 'credits never pay the tip: the waiter still collects it');
select is((public.pay_bill_open(null, (select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64))->>'code'), 'not_over', 'a live bill is not started over');
select is((public.pay_bill_end((select (v->>'bill_id')::uuid from t where k='o3'), 'guest', null, '00000000-0000-4000-8000-0000000a4823')->>'outcome'), 'ended', 'the guest cancels before Received');
select is((select status || ':' || end_reason from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='o3')), 'cancelled:cancelled', 'the bill is released');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823', 'mxn', false) b), 22000, 'the credit is free again');
select is((public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '2')->>'code'), 'already_final', 'a released bill is over');
-- Nothing owed outside: both taps close it.
insert into t select 'o4', public.pay_bill_open(null, (select (v->>'bill_id')::uuid from t where k='o3'), '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 's4', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-000000024823', 0, 20000, 0, repeat('d', 64));
insert into t select 'a4', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-0000000a4823', 1, repeat('a', 63) || '3');
select is((select v->>'status' from t where k='a4'), 'opening', 'credits cover everything and no tip: it still waits for the waiter (MESITA-4889)');
select is((public.pay_bill_receive((select (v->>'bill_id')::uuid from t where k='o4'), '00000000-0000-4000-8000-000000024823', 1, repeat('d', 64))->>'outcome'), 'paid', 'whose Receive closes it');
select is((select b.spendable_cents from public.wallet_balance('00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000024823', 'mxn', false) b), 2000, 'the credit is spent');
select is((select confirmed_key_hash from public.pay_bills where id = (select (v->>'bill_id')::uuid from t where k='o4')), repeat('d', 64), 'the waiter who received it is the one on record');
-- The offer changed between Send and Accept.
insert into t select 'o5', public.pay_bill_open(repeat('7', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 's5', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='o5'), '00000000-0000-4000-8000-000000024823', 0, 10000, 0, repeat('d', 64));
-- MESITA-5145: a Prepay bought at the table settles; what was paid is
-- spendable at once, so the bill now uses more credit.
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f4823') on conflict (id) do nothing;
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

update public.pay_codes set place_id = '00000000-0000-4000-8000-000000014823' where token_hash = repeat('7', 64);
insert into t select 'qr', public.pay_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1');
-- ── The scan (MESITA-5464): no code; a live QR or a recent bill names the place ──
select is((public.pay_code_place(repeat('e', 63) || '1', null)->>'code'), 'place_needed', 'a scan needs the QR opened on a place');
select is((public.pay_code_place(repeat('e', 63) || '9', null)->>'code'), 'code_gone', 'a dead QR names nothing');
select is((public.pay_code_place(null, gen_random_uuid())->>'code'), 'code_gone', 'nor an unknown bill');
select is((public.pay_code_place(null, (select (v->>'bill_id')::uuid from t where k='o5'))->>'place_id'), '00000000-0000-4000-8000-000000024823', 'a bill names its place');
select ok(not has_function_privilege('authenticated', 'public.pay_code_place(text, uuid, timestamptz)', 'execute'), 'guests never call the scan');
select ok(not has_function_privilege('anon', 'public.pay_code_place(text, uuid, timestamptz)', 'execute'), 'nor does anyone signed out');
select is((public.pay_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1', p_place_id => '00000000-0000-4000-8000-000000014823')->>'ok'), 'true', 'the QR names it');
select is((public.pay_code_set('00000000-0000-4000-8000-0000000b4823', repeat('e', 63) || '1')->>'ok'), 'true', 'and keeps it when minted again');
select is((public.pay_code_place(repeat('e', 63) || '1', null)->>'place_id'), '00000000-0000-4000-8000-000000014823', 'the scan names the QR''s place');
-- ── 300 bills an hour per place, whatever the key ──
insert into public.pay_bills (consumer_id, place_id, livemode, currency, status, staff_key_hash, expires_at)
select '00000000-0000-4000-8000-0000000a4823', '00000000-0000-4000-8000-000000014823', true, 'mxn', 'cancelled', repeat('0', 64), now() from generate_series(1, 300);
select is((public.pay_bill_open(repeat('e', 63) || '1', null, '00000000-0000-4000-8000-000000014823', 'mxn', false, repeat('9', 64))->>'code'), 'too_many', 'a place opens 300 bills an hour at most');

-- ── The bill as it is typed (MESITA-4883): display only ──
select is((public.pay_code_draft(repeat('e', 63) || '1', 50000, 5000, 'tip')->>'ok'), 'true', 'a holder of the live QR writes the draft');
select is((select draft_bill_cents from public.pay_codes where consumer_id = '00000000-0000-4000-8000-0000000b4823'), 50000, 'on that guest''s row');
select is((public.pay_code_draft(repeat('0', 64), 1, 0, 'bill')->>'code'), 'code_gone', 'an unknown QR writes nothing');
select ok(not has_function_privilege('anon', 'public.pay_code_draft(text, integer, integer, text, timestamptz)', 'execute'), 'clients never call it');

-- ── The tip has a waiter (MESITA-4871) ──
insert into public.consumers (id) select id from auth.users where id = '00000000-0000-4000-8000-0000000f4823';
insert into t select 'qw', public.pay_code_set('00000000-0000-4000-8000-0000000f4823', repeat('6', 64));
insert into t select 'ow', public.pay_bill_open(repeat('6', 64), null, '00000000-0000-4000-8000-000000024823', 'mxn', false, repeat('d', 64));
insert into t select 'sw', public.pay_bill_send((select (v->>'bill_id')::uuid from t where k='ow'), '00000000-0000-4000-8000-000000024823', 0, 10000, 1500, repeat('d', 64), 15, now());
insert into t select 'aw', public.pay_bill_accept((select (v->>'bill_id')::uuid from t where k='ow'), '00000000-0000-4000-8000-0000000f4823', 1, repeat('6', 63) || '1');
select is((select v->>'outcome' from t where k='aw'), 'accepted', 'the guest accepts the bill');
insert into t select 'cw', public.pay_bill_receive((select (v->>'bill_id')::uuid from t where k='ow'), '00000000-0000-4000-8000-000000024823', 1, repeat('d', 64), now());
select is((select v->>'outcome' from t where k='cw'), 'paid', 'and the waiter''s Received pays it, tip and all');

select * from finish();
rollback;
