-- MESITA-8235 (money): Bid Credits leave the MVP with the `bids` flag off, and
-- nothing that was under way is left hanging: a live bid can still be taken
-- back or expires, and a won bid keeps its credit, its bonus still lands on
-- time and a refund still takes the credit back.

begin;

create extension if not exists pgtap with schema public;

select plan(10);

select is((select feature_flags -> 'bids' from public.app_config where id = 1), 'false'::jsonb,
  'the migrations leave the bids flag off');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a8235'), ('00000000-0000-4000-8000-0000000b8235'),
  ('00000000-0000-4000-8000-0000000c8235');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a8235'), ('00000000-0000-4000-8000-0000000b8235'),
  ('00000000-0000-4000-8000-0000000c8235');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018235', 'mesita-8235-one', 'active', 'generating', 'MXN', 'Bids Off Probe One'),
  ('00000000-0000-4000-8000-000000028235', 'mesita-8235-two', 'active', 'generating', 'MXN', 'Bids Off Probe Two');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000018235', 'acct_test_8235a', false, true),
  ('00000000-0000-4000-8000-000000028235', 'acct_test_8235b', false, true);

create or replace function pg_temp.line(p_place uuid) returns jsonb language plpgsql as $$
declare
  v_line uuid;
begin
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at)
  values (p_place, false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1000000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', now() - interval '1 day')
  returning id into v_line;
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a8235', 'standard');
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a8235', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000018235');
select pg_temp.line('00000000-0000-4000-8000-000000028235');

create or replace function pg_temp.send(p_guest text, p_request text) returns uuid language sql as $$
  select (public.wallet_bid_open(p_guest::uuid, p_request::uuid, 20000,
    array['00000000-0000-4000-8000-000000018235'::uuid, '00000000-0000-4000-8000-000000028235'::uuid],
    'pm_test8235card', false, false, 'mxn') ->> 'bid_id')::uuid
$$;
-- ── Bids sent before the switch ──
create temp table bid_a as select pg_temp.send('00000000-0000-4000-8000-0000000a8235', '00000000-0000-4000-8000-00000000a235') as id;
create temp table bid_b as select pg_temp.send('00000000-0000-4000-8000-0000000b8235', '00000000-0000-4000-8000-00000000b235') as id;
create temp table bid_c as select pg_temp.send('00000000-0000-4000-8000-0000000c8235', '00000000-0000-4000-8000-00000000c235') as id;

select is(public.wallet_bid_cancel('00000000-0000-4000-8000-0000000a8235', (select id from bid_a)) ->> 'status', 'cancelled',
  'the guest still takes a live bid back');

update public.wallet_bids set created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute'
 where id = (select id from bid_b);
select public.wallet_bids_expire();
select is((select status from public.wallet_bids where id = (select id from bid_b)), 'expired',
  'the minute cron still expires a bid nobody accepted');

-- ── A won bid's money ──
select public.wallet_bid_accept_open((select id from bid_c), '00000000-0000-4000-8000-000000018235', 'acct_test_8235a');
create temp table won as select purchase_id as id from public.wallet_bids where id = (select id from bid_c);
update public.wallet_purchases set status = 'open' where id = (select id from won);
select is(public.wallet_credit_purchase((select id from won), 'pi_test_8235', now(), now() + interval '3 hours') ->> 'outcome',
  'credited', 'the charge of a won bid is credited');
select public.wallet_bids_expire();
select is((select status from public.wallet_bids where id = (select id from bid_c)), 'accepted', 'and the bid is won');
select is(
  (select concat_ws('|', spendable_cents, pending_cents) from public.wallet_balance(
    '00000000-0000-4000-8000-0000000c8235', '00000000-0000-4000-8000-000000018235', 'mxn', false)),
  '20000|6000', 'the price is spendable now and the bonus waits');
select is(
  (select count(*)::integer from public.wallet_notify_ready_credit_rows(false, now() + interval '2 hours 59 minutes')
    where consumer_id = '00000000-0000-4000-8000-0000000c8235'), 0, 'the bonus does not land early');
select is(
  (select array_agg(amount_cents::integer) from public.wallet_notify_ready_credit_rows(false, now() + interval '3 hours 1 minute')
    where consumer_id = '00000000-0000-4000-8000-0000000c8235'), array[6000], 'the bonus lands 3 hours later');
select is(public.wallet_refund_purchase((select id from won), 20000, 'refund') ->> 'reversed_cents', '26000',
  'a refund still takes back the price and the bonus');
select is((select count(*)::integer from public.wallet_bids where status in ('live', 'accepting')), 0, 'nothing is left hanging');

select * from finish();
rollback;
