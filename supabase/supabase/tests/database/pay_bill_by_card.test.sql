-- MESITA-6653 — Pay Bill by card through Mesita, every transition:
--   · the switch: pay_cards Off (every place today) refuses a card Pay;
--   · a card Pay holds the credit on ONE card row and the ticket reads
--     confirming: the guest's ✕, the timer, the waiter's Receive and
--     pay_bill_pay all leave it alone;
--   · the same Pay again is the same row (double-charge protection);
--   · Stripe said no (wallet_release_payment, the receiver's and the cron's
--     door): the credit is free and the bill is back at version + 1, or ends
--     as the timer's past its clock;
--   · Stripe said paid (wallet_settle_payment): the bill is paid by card,
--     the credit spent once, replay-safe; money for a row already let go is
--     needs_review, never lost; a paid row is never failed;
--   · Stripe's MX$10 minimum, a bill the waiter already received, and a bill
--     credit covers are refused; a row the cron gives up on marks the bill
--     for review; a late cancel then leaves that row and its bill alone
--     (MESITA-6660), and a row Mesita retries that Stripe cancels reopens
--     the bill with its review mark cleared.

begin;

create extension if not exists pgtap with schema public;

select plan(43);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016653', 'mesita-6653-card', 'active', 'generating', 'MXN', 'Card Probe');
update public.place_google set google_name = 'Card Probe' where place_id = '00000000-0000-4000-8000-000000016653';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016653', 'acct_test_6653', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-000000016653', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
        'ecb', 1000000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '6653')::uuid; $$;
-- available|pending|held|spendable
create function pg_temp.balance(p_n integer) returns text language sql as $$
  select concat_ws('|', available_cents, pending_cents, held_cents, spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000016653', 'mxn', false); $$;
create function pg_temp.spends(p_n integer) returns text language sql as $$
  select concat_ws('|', count(*), coalesce(sum(amount_cents), 0)) from public.wallet_entries
   where consumer_id = pg_temp.guest(p_n) and place_id = '00000000-0000-4000-8000-000000016653' and kind = 'spend'; $$;
-- status|version|tender|card|credit|charging?
create function pg_temp.bill(p_bill uuid) returns text language sql as $$
  select concat_ws('|', status, version, coalesce(tender, '-'), coalesce(card_cents::text, '-'),
                   coalesce(credit_cents::text, '-'), (charging_at is not null)::text)
    from public.pay_bills where id = p_bill; $$;
create function pg_temp.row(p_payment uuid) returns text language sql as $$
  select concat_ws('|', status, part, credit_cents, card_cents, tip_cents, application_fee_cents, coalesce(stripe_payment_intent_id, '-'))
    from public.wallet_payments where id = p_payment; $$;
-- A guest with MX$220 of credit at the place (p_credit) or none.
create function pg_temp.arrives(p_n integer, p_credit boolean) returns void language plpgsql as $$
declare g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  if p_credit then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
    values (g, g, '00000000-0000-4000-8000-000000016653', 20000, 'mxn', 'open', 'acct_test_6653',
            'voucher_200', 2000, 0, 'cs_test_6653_' || p_n);
    perform public.wallet_credit_purchase(g, 'pi_test_6653_v' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
end $$;
create function pg_temp.sent(p_n integer, p_k integer, p_bill integer, p_tip integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr6653-' || p_n || '-' || p_k), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000016653', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000016653', 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.card(p_n integer, p_bill uuid, p_version integer) returns jsonb language sql as $$
  select public.pay_bill_accept_card(p_bill, pg_temp.guest(p_n), p_version, repeat(md5('tok' || p_bill::text), 2), 'acct_test_6653'); $$;

create temp table s (k text primary key, id uuid);

select pg_temp.arrives(1, true);
select pg_temp.arrives(2, false);
select pg_temp.arrives(3, true);
select pg_temp.arrives(4, false);
select pg_temp.arrives(5, false);

-- ── 1. The switch: Off refuses ──
insert into s select 'a', pg_temp.sent(1, 1, 50000, 5000);
select is((select pg_temp.card(1, id, 1)->>'code' from s where k = 'a'), 'card_off', 'pay_cards Off: no card pays a bill');
select is((select pg_temp.bill(id) from s where k = 'a'), 'sent|1|-|-|-|false', 'and the bill is untouched');

update public.place_settings set pay_cards = true where place_id = '00000000-0000-4000-8000-000000016653';

-- ── 2. A card Pay: credit first, the card for the rest and the tip ──
insert into s select 'pa', (pg_temp.card(1, id, 1)->>'payment_id')::uuid from s where k = 'a';
select is((select pg_temp.bill(id) from s where k = 'a'), 'accepted|1|card|33000|22000|true',
  'accepted by card: MX$220 credit, MX$330 charged (MX$280 of bill + MX$50 tip), charging');
select is((select pg_temp.row(id) from s where k = 'pa'), 'open|card|22000|28000|5000|1400|-',
  'one card row: the credit held, the card part and the tip, Mesita''s 5% of the MX$280 card part (MX$14), never of the tip or the credit (MESITA-6725)');
select is(pg_temp.balance(1), '22000|0|22000|0', 'the credit is held, nothing spent');
select is((select pg_temp.card(1, id, 1)->>'payment_id' from s where k = 'a'), (select id::text from s where k = 'pa'),
  'the same Pay again is the same row: one charge');
select is((select count(*)::integer from public.wallet_payments where bill_id = (select id from s where k = 'a')), 1,
  'and no second row');

-- ── 3. Nothing ends a charging bill ──
select is((select public.pay_bill_end(id, 'guest', null, pg_temp.guest(1))->>'code' from s where k = 'a'), 'confirming',
  'the guest''s ✕ waits for Stripe');
select is((select public.pay_bill_end(id, 'timer', null, null, now() + interval '30 minutes')->>'code' from s where k = 'a'), 'confirming',
  'the timer waits for Stripe, past the ten minutes');
select is((select public.pay_bill_receive(id, '00000000-0000-4000-8000-000000016653', 1, repeat('e', 64))->>'code' from s where k = 'a'),
  'confirming', 'the waiter''s Receive does not pay a card bill');
select is((select public.pay_bill_pay(id)->>'code' from s where k = 'a'), 'card_pending', 'nor does pay_bill_pay before Stripe');
select is(pg_temp.spends(1), '0|0', 'nothing spent');

-- ── 4. Declined: the credit is free, the bill is back at version 2 ──
select is((select public.wallet_release_payment(id, 'failed', 'card_declined:generic')->>'outcome' from s where k = 'pa'), 'released',
  'the release door takes the card row');
select is((select pg_temp.bill(id) from s where k = 'a'), 'sent|2|-|-|-|false', 'the bill is the guest''s to answer again, at a new version');
select is((select split_part(pg_temp.row(id), '|', 1) from s where k = 'pa'), 'failed', 'the card row failed');
select is(pg_temp.balance(1), '22000|0|0|22000', 'the credit is free');
select is((select public.wallet_release_payment(id, 'failed', 'again')->>'outcome' from s where k = 'pa'), 'released',
  'a second release is a replay');
select is((select pg_temp.bill(id) from s where k = 'a'), 'sent|2|-|-|-|false', 'and moves nothing');
select is((select pg_temp.card(1, id, 1)->>'code' from s where k = 'a'), 'quote_changed', 'the old version is refused');

-- ── 5. Another card at version 2: Stripe says paid ──
insert into s select 'pb', (pg_temp.card(1, id, 2)->>'payment_id')::uuid from s where k = 'a';
select isnt((select id from s where k = 'pb'), (select id from s where k = 'pa'), 'a new version opens a new row (a new idempotency key)');
select is((select public.wallet_settle_payment(id, 'pi_test_6653_b')->>'outcome' from s where k = 'pb'), 'paid',
  'the settle door pays the card bill');
select is((select pg_temp.bill(id) from s where k = 'a'), 'paid|2|card|33000|22000|true', 'the bill is paid by card');
select is((select pg_temp.row(id) from s where k = 'pb'), 'paid|card|22000|28000|5000|1400|pi_test_6653_b', 'the row names its PaymentIntent');
select is(pg_temp.spends(1) || ' ' || pg_temp.balance(1), '1|-22000 0|0|0|0', 'the credit is spent once, to the cent');
select is((select public.wallet_settle_payment(id, 'pi_test_6653_b')->>'outcome' from s where k = 'pb'), 'already_paid',
  'the webhook and the cron again: a replay');
select is(pg_temp.spends(1), '1|-22000', 'still one spend');
select is((select public.pay_bill_card_failed(b.id, p.id, 'late_cancel')->>'code' from s b, s p where b.k = 'a' and p.k = 'pb'),
  'paid', 'a paid row is never failed');

-- ── 6. Money for a row already let go: needs_review, never lost ──
select is((select public.wallet_settle_payment(id, 'pi_test_6653_a')->>'outcome' from s where k = 'pa'), 'late_completion',
  'the failed row''s charge succeeded after all');
select is((select split_part(pg_temp.row(id), '|', 1) from s where k = 'pa'), 'needs_review', 'it reads needs_review');

-- ── 7. Stripe's minimum, a bill paid outside, a bill credit covers ──
insert into s select 'min', pg_temp.sent(2, 1, 800, 0);
select is((select pg_temp.card(2, id, 1)->>'code' from s where k = 'min'), 'card_minimum', 'MX$8 is under Stripe''s MX$10');
select public.pay_bill_end(id, 'guest', null, pg_temp.guest(2)) from s where k = 'min';
insert into s select 'rec', pg_temp.sent(2, 2, 30000, 0);
select public.pay_bill_accept(id, pg_temp.guest(2), 1, repeat('f', 64)) from s where k = 'rec';
select is((select pg_temp.card(2, id, 1)->>'code' from s where k = 'rec'), 'already_final',
  'the guest already said they paid it outside: no card on top');
insert into s select 'cov', pg_temp.sent(3, 1, 10000, 0);
select is((select pg_temp.card(3, id, 1)->>'code' from s where k = 'cov'), 'nothing_to_charge', 'credit covers it: the plain Pay');

-- ── 7b. "Use my credits" off (MESITA-7096): the card takes it all ──
insert into s select 'poff', (public.pay_bill_accept_card(id, pg_temp.guest(3), 1, repeat('9', 64),
  (select stripe_account_id from public.place_payment_accounts where place_id = '00000000-0000-4000-8000-000000016653'),
  p_use_credits => false)->>'payment_id')::uuid from s where k = 'cov';
select is((select pg_temp.row(id) from s where k = 'poff'), 'open|card|0|10000|0|500|-',
  'no credit held: the whole MX$100 on the card, Mesita''s 5% of it');
select is((select public.wallet_release_payment(id, 'failed', 'card_declined:generic')->>'outcome' from s where k = 'poff'), 'released', 'declined');
select is((select (quote->>'credit_cents') || '|' || version from public.pay_bills where id = (select id from s where k = 'cov')), '10000|2',
  'back with the guest, the bill is priced with the credit again');

-- ── 8. A card that fails past the clock ends the ticket as the timer's ──
insert into s select 'late', pg_temp.sent(4, 1, 30000, 0);
insert into s select 'pl', (pg_temp.card(4, id, 1)->>'payment_id')::uuid from s where k = 'late';
select is((select public.pay_bill_card_failed(b.id, p.id, 'pi_canceled', now() + interval '11 minutes')->>'outcome'
             from s b, s p where b.k = 'late' and p.k = 'pl'), 'ended', 'a 3-D Secure left past the ten minutes');
select is((select status || '|' || coalesce(ended_by, '-') from public.pay_bills where id = (select id from s where k = 'late')),
  'expired|timer', 'the ticket ends as the timer''s');

-- ── 9. The cron gives up: the bill is marked for review ──
insert into s select 'stuck', pg_temp.sent(5, 1, 30000, 0);
insert into s select 'ps', (pg_temp.card(5, id, 1)->>'payment_id')::uuid from s where k = 'stuck';
select public.wallet_give_up('payment', id, 'give_up') from s where k = 'ps';
select isnt((select needs_review_at from public.pay_bills where id = (select id from s where k = 'stuck')), null,
  'Stripe never answered: both phones read "checking"');
select is((select public.wallet_release_payment(id, 'failed', 'pi_canceled')->>'outcome' from s where k = 'ps'), 'unchanged',
  'MESITA-6660: a late cancel on a row in review changes nothing');
select is((select pg_temp.bill(id) || '|' || (needs_review_at is not null)::text from public.pay_bills where id = (select id from s where k = 'stuck')),
  'accepted|1|card|30000|0|true|true', 'the bill stays charging and marked for review, at its version');
select is((select split_part(pg_temp.row(id), '|', 1) from s where k = 'ps'), 'needs_review', 'the row stays in review for Mesita');
-- Mesita's Retry settle puts the row back to open; Stripe then says canceled.
update public.wallet_payments set status = 'open' where id = (select id from s where k = 'ps');
select is((select public.wallet_release_payment(id, 'failed', 'pi_canceled')->>'bill' from s where k = 'ps'), 'reopened',
  'a retried row Stripe cancels gives the bill back');
select is((select pg_temp.bill(id) || '|' || (needs_review_at is not null)::text from public.pay_bills where id = (select id from s where k = 'stuck')),
  'sent|2|-|-|-|false|false', 'at a new version, its review mark cleared');

select * from finish();
rollback;
