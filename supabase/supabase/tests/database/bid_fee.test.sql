-- MESITA-6648, MESITA-6725 — every Mesita fee, charged monthly (money). The
-- statement sums every unstated row paid before the cut: bids (10%), vouchers
-- (5%) and card bills (5% of the card part) opened since mesita_fee_since(),
-- less the share refunded, nothing for a lost dispute, an unpaid row, a bill
-- paid with credit or at the table, or a voucher from before the 5% began. It
-- waits under the minimum, takes the place's currency, states a row at most
-- once, keeps one unpaid charge per place, and an unpaid charge (failed or no
-- card) shuts the place out of new bids.

begin;

create extension if not exists pgtap with schema public;

select plan(24);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a6648');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a6648');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016648', 'mesita-6648-one', 'active', 'generating', 'MXN', 'Fee Probe One'),
  ('00000000-0000-4000-8000-000000026648', 'mesita-6648-two', 'active', 'generating', 'MXN', 'Fee Probe Two'),
  ('00000000-0000-4000-8000-000000036648', 'mesita-6648-three', 'active', 'generating', 'MXN', 'Fee Probe Three'),
  ('00000000-0000-4000-8000-000000046725', 'mesita-6725-four', 'active', 'generating', 'MXN', 'Fee Probe Four'),
  ('00000000-0000-4000-8000-000000056725', 'mesita-6725-five', 'active', 'generating', 'USD', 'Fee Probe Five');
update public.place_settings set bids = true
 where place_id in ('00000000-0000-4000-8000-000000016648', '00000000-0000-4000-8000-000000026648',
                    '00000000-0000-4000-8000-000000036648');

create or replace function pg_temp.bid_row(p_place text, p_amount int, p_fee int, p_status text,
                                           p_paid timestamptz, p_refunded int default 0,
                                           p_dispute text default null) returns uuid language sql as $$
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode, voucher,
                                       bonus_cents, application_fee_cents, fee_collected, paid_at, refunded_cents,
                                       dispute_status, stripe_account_id, stripe_payment_intent_id)
  values ('00000000-0000-4000-8000-0000000a6648', p_place::uuid, p_amount, 'mxn', p_status, false, 'bid', 0, p_fee,
          'invoice', p_paid, p_refunded, p_dispute, 'acct_test_6648', 'pi_test_' || gen_random_uuid())
  returning id
$$;

-- Place 1, before the cut: MX$1,000 (fee 100), MX$500 half refunded (fee 50 → 25),
-- MX$200 lost in a dispute (0), MX$1,000 fully refunded (0). After the cut:
-- MX$1,000 (waits for next month). Total stated: MX$125.
select pg_temp.bid_row('00000000-0000-4000-8000-000000016648', 100000, 10000, 'paid', '2027-01-10');
select pg_temp.bid_row('00000000-0000-4000-8000-000000016648', 50000, 5000, 'partly_refunded', '2027-01-11', 25000);
select pg_temp.bid_row('00000000-0000-4000-8000-000000016648', 20000, 2000, 'paid', '2027-01-12', 0, 'lost');
select pg_temp.bid_row('00000000-0000-4000-8000-000000016648', 100000, 10000, 'refunded', '2027-01-13', 100000);
select pg_temp.bid_row('00000000-0000-4000-8000-000000016648', 100000, 10000, 'paid', '2027-02-02');
-- Place 2: MX$50 of bids (fee 5): under the MX$10 minimum.
select pg_temp.bid_row('00000000-0000-4000-8000-000000026648', 5000, 500, 'paid', '2027-01-15');

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('authenticated', 'public.place_bid_fee_charges', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_bid_fee_lines', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_fee_payment_lines', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_fee_cards', 'SELECT')
    and not has_table_privilege('anon', 'public.place_fee_cards', 'SELECT'),
  'the fee tables are EF-only');
select ok(
  not has_function_privilege('authenticated', 'public.place_bid_fee_statement_open(uuid, boolean, timestamptz, integer)', 'EXECUTE'),
  'only the service role cuts a statement');

-- ━━━ The statement ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table s1 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000016648', false, '2027-02-01 06:00+00', 1000) as r;
select is((select (r -> 'charge' ->> 'amount_cents')::int from s1), 12500,
  'the sum: each row''s fee less the share refunded; nothing for a lost dispute, a full refund or a row after the cut');
select is((select r ->> 'cut' from s1), 'true', 'a new charge is cut');
select is((select count(*)::int from public.place_bid_fee_lines where charge_id = (select (r -> 'charge' ->> 'id')::uuid from s1)), 4,
  'it names the four rows from before the cut');

create temp table s2 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000016648', false, '2027-03-01 06:00+00', 1000) as r;
select is((select r -> 'charge' ->> 'id' from s2), (select r -> 'charge' ->> 'id' from s1),
  'while it is unpaid, the open charge comes back: one unpaid charge per place');

update public.place_bid_fee_charges set status = 'paid', paid_at = now()
 where id = (select (r -> 'charge' ->> 'id')::uuid from s1);
create temp table s3 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000016648', false, '2027-03-01 06:00+00', 1000) as r;
select is((select (r -> 'charge' ->> 'amount_cents')::int from s3), 10000,
  'next month: only the row not yet stated, never one charged before');

select throws_ok($$insert into public.place_bid_fee_lines (purchase_id, charge_id, fee_cents)
                   select purchase_id, (select (r -> 'charge' ->> 'id')::uuid from s3), 1
                     from public.place_bid_fee_lines limit 1$$,
  '23505', null, 'a row is stated at most once');

create temp table s4 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000026648', false, '2027-02-01 06:00+00', 1000) as r;
select ok((select r -> 'charge' = 'null'::jsonb from s4), 'under the MX$10 minimum: no charge');
select is((select (r ->> 'owed_cents')::int from s4), 500, '... and the MX$5 waits');
select is((select count(*)::int from public.place_bid_fee_lines l join public.wallet_purchases w on w.id = l.purchase_id
            where w.place_id = '00000000-0000-4000-8000-000000026648'), 0, '... unstated, so it carries forward');

-- ━━━ Vouchers and bills (MESITA-6725) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function pg_temp.voucher_row(p_place text, p_amount int, p_fee int, p_currency text,
                                               p_paid timestamptz, p_created timestamptz default now())
returns uuid language sql as $$
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode, voucher,
                                       bonus_cents, application_fee_cents, fee_collected, paid_at, created_at,
                                       stripe_account_id, stripe_payment_intent_id)
  values ('00000000-0000-4000-8000-0000000a6648', p_place::uuid, p_amount, p_currency, 'paid', false, 'voucher_200', 0,
          p_fee, 'invoice', p_paid, p_created, 'acct_test_6725', 'pi_test_' || gen_random_uuid())
  returning id
$$;
create or replace function pg_temp.bill_row(p_place text, p_part text, p_credit int, p_card int, p_tip int, p_fee int,
                                            p_paid timestamptz)
returns uuid language sql as $$
  insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, tip_cents, currency,
                                      status, livemode, part, application_fee_cents, stripe_account_id, paid_at)
  values ('00000000-0000-4000-8000-0000000a6648', p_place::uuid, p_credit + p_card, p_credit, p_card, p_tip, 'mxn',
          'paid', false, p_part, p_fee, case when p_card > 0 then 'acct_test_6725' end, p_paid)
  returning id
$$;

-- Place 4, before the cut: a MX$1,000 bid (fee 100), a MX$200 voucher (5%:
-- MX$10), a card bill of MX$500 with MX$220 of credit, MX$280 by card and a
-- MX$50 tip (5% of the card part: MX$14), a MX$100 bill paid all in credit
-- (no fee), and a MX$200 voucher opened before the 5% began (stored MX$10,
-- never billed). Total: MX$124.
select pg_temp.bid_row('00000000-0000-4000-8000-000000046725', 100000, 10000, 'paid', '2027-01-10');
select pg_temp.voucher_row('00000000-0000-4000-8000-000000046725', 20000, 1000, 'mxn', '2027-01-11');
select pg_temp.bill_row('00000000-0000-4000-8000-000000046725', 'card', 22000, 28000, 5000, 1400, '2027-01-12');
select pg_temp.bill_row('00000000-0000-4000-8000-000000046725', 'credit', 10000, 0, 0, 0, '2027-01-13');
select pg_temp.voucher_row('00000000-0000-4000-8000-000000046725', 20000, 1000, 'mxn', '2027-01-14', '2026-11-30');

create temp table v1 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000046725', false, '2027-02-01 06:00+00', 1000) as r;
select is((select (r -> 'charge' ->> 'amount_cents')::int from v1), 12400,
  'one monthly charge: the bid''s 10%, the voucher''s 5% and the card bill''s 5%; nothing on a credit bill or a voucher from before the 5%');
select is((select count(*)::int from public.place_bid_fee_lines where charge_id = (select (r -> 'charge' ->> 'id')::uuid from v1)), 2,
  'it names the bid and the voucher');
select is((select count(*)::int from public.place_fee_payment_lines where charge_id = (select (r -> 'charge' ->> 'id')::uuid from v1)), 1,
  'and the one card bill');
select is((select sum(fee_cents)::int from public.place_fee_payment_lines where charge_id = (select (r -> 'charge' ->> 'id')::uuid from v1)), 1400,
  'the bill owes 5% of its card part, never of the tip');

update public.place_bid_fee_charges set status = 'paid', paid_at = now()
 where id = (select (r -> 'charge' ->> 'id')::uuid from v1);
create temp table v2 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000046725', false, '2027-03-01 06:00+00', 1000) as r;
select ok((select r -> 'charge' = 'null'::jsonb from v2), 'next month: no bill or voucher is charged twice');
select is((select (public.place_bid_fee_summary('00000000-0000-4000-8000-000000046725', false) ->> 'unstated_cents')::int), 0,
  'the Payments summary owes nothing more');

-- Place 5, in US dollars: a US$10 voucher (5%: 50 cents) reaches Stripe's
-- minimum of 50 hundredths; the charge is in dollars.
select pg_temp.voucher_row('00000000-0000-4000-8000-000000056725', 1000, 50, 'usd', '2027-01-11');
select is((select (public.place_bid_fee_summary('00000000-0000-4000-8000-000000056725', false) ->> 'currency')),
  'usd', 'the summary names the place''s currency');
create temp table u1 as
  select public.place_bid_fee_statement_open('00000000-0000-4000-8000-000000056725', false, '2027-02-01 06:00+00', 1000) as r;
select is((select r -> 'charge' ->> 'currency' from u1), 'usd', 'a US place is charged in dollars');
select is((select (r -> 'charge' ->> 'amount_cents')::int from u1), 50, '... from 50 hundredths up, not MX$10');

-- ━━━ The pause ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_bid_fee_charges set status = 'failed'
 where id = (select (r -> 'charge' ->> 'id')::uuid from s3);
create temp table b1 as
  select public.wallet_bid_open('00000000-0000-4000-8000-0000000a6648', gen_random_uuid(), 20000,
         array['00000000-0000-4000-8000-000000016648', '00000000-0000-4000-8000-000000026648',
               '00000000-0000-4000-8000-000000036648']::uuid[], 'pm_test6648', true, false) as r;
select is((select r ->> 'code' from b1), 'place_unavailable', 'a place with a failed fee charge takes no new bid');
select is((select r -> 'place_ids' from b1), '["00000000-0000-4000-8000-000000016648"]'::jsonb, '... only that place');
select is((select (public.place_bid_fee_summary('00000000-0000-4000-8000-000000016648', false) -> 'open' ->> 'status')),
  'failed', 'the Payments summary shows the unpaid charge');

update public.place_bid_fee_charges set status = 'paid', paid_at = now()
 where id = (select (r -> 'charge' ->> 'id')::uuid from s3);
create temp table b2 as
  select public.wallet_bid_open('00000000-0000-4000-8000-0000000a6648', gen_random_uuid(), 20000,
         array['00000000-0000-4000-8000-000000016648', '00000000-0000-4000-8000-000000026648']::uuid[],
         'pm_test6648', true, false) as r;
select isnt((select r ->> 'code' from b2), 'place_unavailable', 'paid: the place takes bids again');

select * from finish();
rollback;
