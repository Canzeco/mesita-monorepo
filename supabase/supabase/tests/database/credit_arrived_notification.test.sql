-- MESITA-5757 — a guest is told when the credit they paid for arrives
-- (credit_arrived, written by wallet_credit_purchase) and again when the bonus
-- arrives (credit_ready, written by the settle cron through
-- wallet_notify_ready_credit_rows): one row each per purchase.
--
-- Two settle paths racing on one purchase, in two real sessions, are in
-- credit_arrived_notification_concurrent.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(19);

-- ── Fixtures ──
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5757');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5757');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015757', 'mesita-5757-probe', 'active', 'generating', 'MXN', 'Arrival Probe');
update public.place_google set google_name = 'Arrival Probe' where place_id = '00000000-0000-4000-8000-000000015757';

-- Medium: pay MX$1,000, bonus MX$150.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents)
values ('00000000-0000-4000-8000-0000000d5757', '00000000-0000-4000-8000-0000000a5757', '00000000-0000-4000-8000-000000015757',
        100000, 'mxn', 'open', 'acct_test_5757', 'voucher_1000', 15000);
-- A purchase with no bonus.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents)
values ('00000000-0000-4000-8000-0000000e5757', '00000000-0000-4000-8000-0000000a5757', '00000000-0000-4000-8000-000000015757',
        50000, 'mxn', 'open', 'acct_test_5757', 'voucher_200', 0);
-- A basket: the lead MX$200 + MX$20, its follower MX$1,000 + MX$200.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents)
values ('00000000-0000-4000-8000-0000000b5757', '00000000-0000-4000-8000-0000000a5757', '00000000-0000-4000-8000-000000015757',
        20000, 'mxn', 'open', 'acct_test_5757', 'voucher_200', 2000);
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, basket_lead_id)
values ('00000000-0000-4000-8000-0000000f5757', '00000000-0000-4000-8000-0000000a5757', '00000000-0000-4000-8000-000000015757',
        100000, 'mxn', 'open', 'acct_test_5757', 'voucher_1000', 20000, '00000000-0000-4000-8000-0000000b5757');
-- A refunded purchase.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents,
                                     paid_at, refunded_cents)
values ('00000000-0000-4000-8000-0000000c5757', '00000000-0000-4000-8000-0000000a5757', '00000000-0000-4000-8000-000000015757',
        20000, 'mxn', 'refunded', 'acct_test_5757', 'voucher_200', 2000, now() - interval '1 day', 20000);

create function pg_temp.arrived(p_key text) returns jsonb language sql as $$
  select payload from public.consumer_notifications where kind = 'credit_arrived' and payload ->> 'key' = p_key; $$;
create function pg_temp.arrived_count(p_key text) returns integer language sql as $$
  select count(*)::integer from public.consumer_notifications where kind = 'credit_arrived' and payload ->> 'key' = p_key; $$;

-- ── The schema ──
select has_index('public', 'consumer_notifications', 'consumer_notifications_credit_arrived_key',
  'one credit_arrived row per purchase is an index');
select ok(
  not has_function_privilege('anon', 'public.wallet_notify_purchase_credited(uuid, timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_notify_purchase_credited(uuid, timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.wallet_notify_ready_credit_rows(boolean, timestamptz, interval)', 'EXECUTE'),
  'the two writers are the service role''s only');

-- ── A purchase credited: one row, with both amounts and the place ──
create temp table ans as
  select public.wallet_credit_purchase('00000000-0000-4000-8000-0000000d5757', 'pi_test_5757a', now(), now() + interval '3 hours') as r;
select is((select r ->> 'outcome' from ans), 'credited', 'the credit answers credited');
select is((select (r ->> 'notification_id')::uuid from ans),
  (select id from public.consumer_notifications where kind = 'credit_arrived' and payload ->> 'key' = '00000000-0000-4000-8000-0000000d5757'),
  'and names the row it wrote, for the push');
select is(pg_temp.arrived_count('00000000-0000-4000-8000-0000000d5757'), 1, 'one credit_arrived row');
select is(
  (select concat_ws('|', p ->> 'amount_cents', p ->> 'bonus_cents', p ->> 'currency', p ->> 'place_name', p ->> 'bonus_wait_minutes', p ->> 'place_id')
     from (select pg_temp.arrived('00000000-0000-4000-8000-0000000d5757') as p) s),
  '100000|15000|mxn|Arrival Probe|180|00000000-0000-4000-8000-000000015757',
  'it says MX$1,000 at the place, bonus MX$150 in 3 hours (180 minutes)');

-- ── Settled again (the cron after the webhook): nothing more ──
select is(
  public.wallet_credit_purchase('00000000-0000-4000-8000-0000000d5757', 'pi_test_5757a', now(), now() + interval '3 hours') ->> 'outcome',
  'already_paid', 'a second settle answers already_paid');
select is(pg_temp.arrived_count('00000000-0000-4000-8000-0000000d5757'), 1, 'and writes no second row');
do $$ begin
  perform public.wallet_notify_purchase_credited('00000000-0000-4000-8000-0000000d5757', now() + interval '3 hours');
end $$;
select is((pg_temp.arrived('00000000-0000-4000-8000-0000000d5757') ->> 'amount_cents')::integer, 100000,
  'the writer called again for a counted purchase adds nothing');

-- ── No bonus: no bonus sentence to say ──
do $$ begin
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000000e5757', 'pi_test_5757b', now(), now() + interval '3 hours');
end $$;
select is(
  (select concat_ws('|', p ->> 'amount_cents', p ->> 'bonus_cents', coalesce(p ->> 'bonus_at', 'no bonus_at'), coalesce(p ->> 'bonus_wait_minutes', 'no wait'))
     from (select pg_temp.arrived('00000000-0000-4000-8000-0000000e5757') as p) s),
  '50000|0|no bonus_at|no wait', 'a purchase with no bonus writes its row without a bonus time');

-- ── A basket: one row for the charge, both rows counted once ──
do $$ begin
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000000b5757', 'pi_test_5757c', now(), now() + interval '3 hours');
  perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000000f5757', 'pi_test_5757c', now(), now() + interval '3 hours');
  perform public.wallet_notify_purchase_credited('00000000-0000-4000-8000-0000000f5757', now() + interval '3 hours');
end $$;
select is(pg_temp.arrived_count('00000000-0000-4000-8000-0000000f5757'), 0, 'a follower writes no row of its own');
select is(
  (select concat_ws('|', p ->> 'amount_cents', p ->> 'bonus_cents', jsonb_array_length(p -> 'purchase_ids'), p ->> 'bonus_wait_minutes')
     from (select pg_temp.arrived('00000000-0000-4000-8000-0000000b5757') as p) s),
  '120000|22000|2|180', 'the lead''s row says the whole basket: MX$1,200, bonus MX$220, each row once');

-- ── Refunded or never paid: nothing ──
select is(
  public.wallet_credit_purchase('00000000-0000-4000-8000-0000000c5757', 'pi_test_5757d', now(), now() + interval '3 hours') ->> 'outcome',
  'already_paid', 'a refunded purchase is not credited');
select is(pg_temp.arrived_count('00000000-0000-4000-8000-0000000c5757'), 0, 'and writes no row');
select is(public.wallet_notify_purchase_credited('00000000-0000-4000-8000-0000000c5757', now()), null,
  'the writer refuses a purchase that is not paid');

-- ── The bonus: one row when it lands, however many ticks ──
create temp table ready1 as
  select * from public.wallet_notify_ready_credit_rows(false, now() + interval '3 hours 1 minute')
   where consumer_id = '00000000-0000-4000-8000-0000000a5757';
select is((select count(*)::integer from ready1), 1,
  'the bonuses that land together write one credit_ready row');
select is(
  (select concat_ws('|', n.payload ->> 'amount_cents', n.payload ->> 'currency', r.place_name, r.place_id, r.amount_cents, r.currency)
     from ready1 r join public.consumer_notifications n on n.id = r.notification_id),
  '37000|mxn|Arrival Probe|00000000-0000-4000-8000-000000015757|37000|mxn',
  'it names the bonus (MX$150 + MX$20 + MX$200) and the place, and the answer names the row for the push');
select is(
  (select count(*)::integer from public.wallet_notify_ready_credit_rows(false, now() + interval '3 hours 2 minutes')
    where consumer_id = '00000000-0000-4000-8000-0000000a5757'),
  0, 'the next tick writes nothing');
select is(
  (select count(*)::integer from public.consumer_notifications
    where consumer_id = '00000000-0000-4000-8000-0000000a5757' and kind = 'credit_ready'),
  1, 'one bonus row in all');

select * from finish();
rollback;
