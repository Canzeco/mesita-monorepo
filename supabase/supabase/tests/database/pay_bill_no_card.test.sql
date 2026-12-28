-- MESITA-8096 (money): no card pays a bill, and credits are never spent twice.
--   · nothing in the database can charge a card for a bill: the door that did
--     refuses every call, and pay_cards is off everywhere;
--   · the guest's Pay leaves what credits do not cover to be paid outside,
--     even at a place whose Stripe account charges;
--   · one bill spends its credits once, however many times Pay, Received or
--     the settle door is called, and credits held by one bill are never spent by two;
--   · credits that land after the guest went to pay their waiter stay in the
--     wallet: the bill is paid as their phone showed it.

begin;

create extension if not exists pgtap with schema public;

select plan(23);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018096', 'mesita-8096-bill', 'active', 'generating', 'MXN', 'Bill Probe');
update public.place_google set google_name = 'Bill Probe' where place_id = '00000000-0000-4000-8000-000000018096';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000018096', 'acct_test_8096', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-000000018096', false, gen_random_uuid(), 100000, 'mxn', 18, current_date,
        'ecb', 1000000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now() - interval '2 days', now() - interval '2 days');

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '8096')::uuid; $$;
-- available|pending|held|spendable
create function pg_temp.balance(p_n integer) returns text language sql as $$
  select concat_ws('|', available_cents, pending_cents, held_cents, spendable_cents)
    from public.wallet_balance(pg_temp.guest(p_n), '00000000-0000-4000-8000-000000018096', 'mxn', false); $$;
create function pg_temp.spends(p_n integer) returns text language sql as $$
  select concat_ws('|', count(*), coalesce(sum(amount_cents), 0)) from public.wallet_entries
   where consumer_id = pg_temp.guest(p_n) and place_id = '00000000-0000-4000-8000-000000018096' and kind = 'spend'; $$;
-- status|version|tender|card|credit|charging?
create function pg_temp.bill(p_bill uuid) returns text language sql as $$
  select concat_ws('|', status, version, coalesce(tender, '-'), coalesce(card_cents::text, '-'),
                   coalesce(credit_cents::text, '-'), (charging_at is not null)::text)
    from public.pay_bills where id = p_bill; $$;
-- A guest with MX$220 of credit at the place (p_credit) or none.
create function pg_temp.arrives(p_n integer, p_credit boolean) returns void language plpgsql as $$
declare g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  if p_credit then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
    values (g, g, '00000000-0000-4000-8000-000000018096', 20000, 'mxn', 'open', 'acct_test_8096',
            'voucher_200', 2000, 0, 'cs_test_8096_' || p_n);
    perform public.wallet_credit_purchase(g, 'pi_test_8096_v' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
end $$;
create function pg_temp.sent(p_n integer, p_k integer, p_bill integer, p_tip integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr8096-' || p_n || '-' || p_k), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000018096', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000018096', 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create temp table s (k text primary key, id uuid);

select pg_temp.arrives(1, true);
select pg_temp.arrives(2, false);

-- ── 1. No door charges a card for a bill ──

-- ── 2. Credits first, the rest outside: MX$550 with MX$220 of credits ──
insert into s select 'a', pg_temp.sent(1, 1, 50000, 5000);
select is((select public.pay_bill_accept_card(id, pg_temp.guest(1), 1, repeat('f', 64), 'acct_test_8096')->>'code' || ' ' || pg_temp.bill(id)
             from s where k = 'a'), 'card_off sent|1|-|-|-|false', 'the card door refuses a sent bill at a place that charges, and moves nothing');
select is((select public.pay_bill_accept(id, pg_temp.guest(1), 1, repeat('f', 64))->>'status' from s where k = 'a'), 'due',
  'Pay: the rest is due at the table');
select is((select pg_temp.bill(id) || '|' || (select cash_cents from public.pay_bills b where b.id = s.id) from s where k = 'a'),
  'accepted|1|cash|0|22000|false|33000', 'MX$220 of credits held, MX$330 outside, MX$0 on a card');
select is((select concat_ws('|', part, credit_cents, card_cents, outside_cents, application_fee_cents, coalesce(stripe_payment_intent_id, '-'))
             from public.wallet_payments where bill_id = (select id from s where k = 'a')),
  'outside|22000|0|28000|0|-', 'one row, with no card, no fee and no Stripe charge');
select is(pg_temp.balance(1), '22000|0|22000|0', 'the credits are held: nothing left to spend anywhere else');

-- ── 3. Spent once ──
select is((select public.pay_bill_accept(id, pg_temp.guest(1), 1, repeat('f', 64))->>'outcome' from s where k = 'a'), 'replayed', 'Pay again is a replay');
select is((select count(*)::integer from public.wallet_payments where bill_id = (select id from s where k = 'a')), 1, 'and holds nothing more');
select public.pay_bill_receive(id, '00000000-0000-4000-8000-000000018096', 1, repeat('e', 64)) from s where k = 'a';
select is(pg_temp.spends(1) || ' ' || pg_temp.balance(1), '1|-22000 0|0|0|0', 'the waiter received it: the credits are spent once');
select public.pay_bill_receive(id, '00000000-0000-4000-8000-000000018096', 1, repeat('e', 64)) from s where k = 'a';
select public.pay_bill_pay(id) from s where k = 'a';
select is((select public.wallet_settle_payment(w.id, 'pi_test_8096')->>'outcome'
             from public.wallet_payments w where w.bill_id = (select id from s where k = 'a')), 'already_paid', 'the settle door is a replay');
select is(pg_temp.spends(1) || ' ' || pg_temp.balance(1), '1|-22000 0|0|0|0', 'still one spend after Received, Pay and settle again');

-- ── 4. The next bill finds no credits: all of it outside ──
insert into s select 'b', pg_temp.sent(1, 2, 10000, 0);
select public.pay_bill_accept(id, pg_temp.guest(1), 1, repeat('f', 64)) from s where k = 'b';
select is((select pg_temp.bill(id) from s where k = 'b'), 'accepted|1|cash|0|0|false', 'no credits left: the whole MX$100 outside');

-- ── 5. No credits at all, at a place that charges cards ──
insert into s select 'c', pg_temp.sent(2, 1, 30000, 0);
select is((select public.pay_bill_accept(id, pg_temp.guest(2), 1, repeat('f', 64))->>'status' from s where k = 'c'), 'due', 'no credits: paid at the table');
select is((select count(*)::integer from public.wallet_payments
            where place_id = '00000000-0000-4000-8000-000000018096' and (card_cents > 0 or part = 'card' or stripe_payment_intent_id is not null)), 0,
  'no bill put a peso on a card');

-- ── 6. A release after the bill is paid gives nothing back ──
select is((select public.wallet_release_payment(w.id, 'failed', 'late')->>'outcome'
             from public.wallet_payments w where w.bill_id = (select id from s where k = 'a')), 'unchanged', 'a late release changes nothing');
select is(pg_temp.spends(1), '1|-22000', 'and the spend stands');

-- ── 7. Credits land while the guest pays the waiter: MX$550 with MX$220 shown ──
create function pg_temp.more(p_n integer, p_k text) returns void language plpgsql as $$
declare p uuid := gen_random_uuid();
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p, pg_temp.guest(p_n), '00000000-0000-4000-8000-000000018096', 20000, 'mxn', 'open', 'acct_test_8096',
          'voucher_200', 2000, 0, 'cs_test_8096_more_' || p_k);
  perform public.wallet_credit_purchase(p, 'pi_test_8096_more_' || p_k, now() - interval '1 minute', now() - interval '1 minute');
end $$;
create function pg_temp.pays(p_n integer, p_bill uuid, p_version integer, p_max integer) returns jsonb language sql as $$
  select public.pay_bill_accept(p_bill, pg_temp.guest(p_n), p_version, repeat('f', 64), p_max_credit_cents => p_max); $$;
select pg_temp.arrives(3, true);
insert into s select 'd', pg_temp.sent(3, 1, 50000, 5000);
select is((select pg_temp.pays(3, id, 1, -1)->>'code' from s where k = 'd'), 'bad_request', 'less than no credit is refused');
select is((select pg_temp.pays(3, id, 1, 30000)->>'code' from s where k = 'd'), 'quote_changed', 'fewer credits than the phone showed is another bill');
select pg_temp.more(3, 'd');
select is((select pg_temp.pays(3, id, version, 22000)->>'status' from s join public.pay_bills b using (id) where k = 'd'), 'due', 'MX$220 more landed: I paid still goes through');
select is((select concat_ws('|', b.credit_cents, b.cash_cents, b.quote->>'outside_cents') from s join public.pay_bills b using (id) where k = 'd'),
  '22000|33000|33000', 'at the MX$330 the guest gave the waiter');
select is(pg_temp.balance(3), '44000|0|22000|22000', 'and the credits that landed are still theirs');
select public.pay_bill_not_received(id, '00000000-0000-4000-8000-000000018096', version) from s join public.pay_bills b using (id) where k = 'd';
update public.wallet_payments set created_at = created_at - interval '1 minute' where bill_id = (select id from s where k = 'd');
select is((select pg_temp.pays(3, id, version, 22000)->>'status' from s join public.pay_bills b using (id) where k = 'd'), 'due', 'after a Not yet, I paid again');
select is((select concat_ws('|', b.credit_cents, b.cash_cents) from s join public.pay_bills b using (id) where k = 'd'), '22000|33000', 'is the same MX$330');
select public.pay_bill_receive(id, '00000000-0000-4000-8000-000000018096', version, repeat('e', 64)) from s join public.pay_bills b using (id) where k = 'd';
select is(pg_temp.spends(3) || ' ' || pg_temp.balance(3), '1|-22000 22000|0|0|22000', 'received: MX$220 spent once, MX$220 left');

select * from finish();
rollback;
