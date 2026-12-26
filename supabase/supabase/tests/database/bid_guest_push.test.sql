-- MESITA-6767 — the guest hears how their bid ended. A bid that becomes
-- failed (the card declined at Accept) or expired writes one bid_ended row,
-- whoever moved it; a won bid's credit_arrived row names its bid; the due
-- list offers an unsent row to the cron, and never a sent one.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

-- Guests a (expires), b (card declined), c (won); places 1 and 2, each with
-- an approved MX$10,000 line.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6767'), ('00000000-0000-4000-8000-0000000b6767'),
  ('00000000-0000-4000-8000-0000000c6767');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6767'), ('00000000-0000-4000-8000-0000000b6767'),
  ('00000000-0000-4000-8000-0000000c6767');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016767', 'mesita-6767-one', 'active', 'generating', 'MXN', 'Guest Push Probe One'),
  ('00000000-0000-4000-8000-000000026767', 'mesita-6767-two', 'active', 'generating', 'MXN', 'Guest Push Probe Two');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016767', 'acct_test_6767a', false, true),
  ('00000000-0000-4000-8000-000000026767', 'acct_test_6767b', false, true);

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
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6767', 'standard');
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6767', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016767');
select pg_temp.line('00000000-0000-4000-8000-000000026767');

create or replace function pg_temp.send(p_guest text, p_request text) returns uuid language sql as $$
  select (public.wallet_bid_open(p_guest::uuid, p_request::uuid, 20000,
    array['00000000-0000-4000-8000-000000016767'::uuid, '00000000-0000-4000-8000-000000026767'::uuid],
    'pm_test6767card', false, false, 'mxn') ->> 'bid_id')::uuid
$$;
create or replace function pg_temp.ended(p_bid uuid) returns jsonb language sql as $$
  select payload from public.consumer_notifications where kind = 'bid_ended' and payload ->> 'key' = p_bid::text
$$;
create or replace function pg_temp.ended_count(p_bid uuid) returns integer language sql as $$
  select count(*)::int from public.consumer_notifications where kind = 'bid_ended' and payload ->> 'key' = p_bid::text
$$;

create temp table bid_a as select pg_temp.send('00000000-0000-4000-8000-0000000a6767', '00000000-0000-4000-8000-00000000a767') as id;
create temp table bid_b as select pg_temp.send('00000000-0000-4000-8000-0000000b6767', '00000000-0000-4000-8000-00000000b767') as id;
create temp table bid_c as select pg_temp.send('00000000-0000-4000-8000-0000000c6767', '00000000-0000-4000-8000-00000000c767') as id;

-- ── The schema ──
select has_index('public', 'consumer_notifications', 'consumer_notifications_bid_ended_key',
  'one bid_ended row per bid is an index');
select ok(
  not has_function_privilege('anon', 'public.wallet_bid_ended_notice(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_bid_ended_notice(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.wallet_bid_guest_pushes_due(boolean, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.wallet_bid_guest_pushes_due(boolean, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.wallet_bid_guest_pushes_due(boolean, integer)', 'EXECUTE'),
  'the writer and the due list are the service role''s only');

-- ── Live: nothing ──
select is(pg_temp.ended_count((select id from bid_a)), 0, 'a live bid has no bid_ended row');

-- ── Expired by the minute cron: one row, no place ──
update public.wallet_bids set created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute'
 where id = (select id from bid_a);
select public.wallet_bids_expire();
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'expired', 'the cron expires the bid');
select is(
  (select concat_ws('|', p ->> 'outcome', p ->> 'bid_id', coalesce(p ->> 'place_id', '-'), p ->> 'amount_cents', p ->> 'livemode')
     from (select pg_temp.ended((select id from bid_a)) as p) s),
  concat_ws('|', 'expired', (select id from bid_a)::text, '-', '20000', 'false'),
  'one bid_ended row: expired, naming the bid and no place');
select is((select consumer_id from public.consumer_notifications where kind = 'bid_ended' and payload ->> 'key' = (select id from bid_a)::text),
  '00000000-0000-4000-8000-0000000a6767'::uuid, 'to the guest who bid');
select public.wallet_bids_expire();
select is(pg_temp.ended_count((select id from bid_a)), 1, 'a second tick writes nothing more');

-- ── Card declined at Accept: one row, naming the place that tried ──
-- MESITA-7662: a refused card fails the bid only when no other place is left
-- to answer, so place 2 passes first.
select public.wallet_bid_decline((select id from bid_b), '00000000-0000-4000-8000-000000026767', null);
select public.wallet_bid_accept_open((select id from bid_b), '00000000-0000-4000-8000-000000016767', 'acct_test_6767a');
select is(public.wallet_bid_accept_close((select id from bid_b), 'failed', 'card_declined',
  (select purchase_id from public.wallet_bids where id = (select id from bid_b))) ->> 'status', 'failed', 'the close fails the bid');
select is(
  (select concat_ws('|', p ->> 'outcome', p ->> 'place_id', p ->> 'place_name')
     from (select pg_temp.ended((select id from bid_b)) as p) s),
  'failed|00000000-0000-4000-8000-000000016767|Guest Push Probe One',
  'one bid_ended row: failed, naming the place');

-- ── Won: no bid_ended row; the credit names its bid ──
select public.wallet_bid_accept_open((select id from bid_c), '00000000-0000-4000-8000-000000026767', 'acct_test_6767b');
update public.wallet_purchases set status = 'open'
 where id = (select purchase_id from public.wallet_bids where id = (select id from bid_c));
select is(public.wallet_credit_purchase((select purchase_id from public.wallet_bids where id = (select id from bid_c)),
  'pi_test_6767c', now(), now() + interval '1 hour') ->> 'outcome', 'credited', 'the won bid''s purchase is credited');
select is(
  (select concat_ws('|', n.payload ->> 'bid_id', n.payload ->> 'bonus_wait_minutes')
     from public.consumer_notifications n
    where n.kind = 'credit_arrived'
      and n.payload ->> 'key' = (select purchase_id::text from public.wallet_bids where id = (select id from bid_c))),
  concat_ws('|', (select id from bid_c)::text, '60'),
  'its credit_arrived row names the bid, the bonus in 60 minutes');
select is(pg_temp.ended_count((select id from bid_c)), 0, 'a won bid has no bid_ended row');

-- ── The due list ──
select is(
  (select count(*)::int from public.wallet_bid_guest_pushes_due(false, 1000) d
    where d.payload ->> 'key' in ((select id from bid_a)::text, (select id from bid_b)::text)),
  2, 'both unsent rows are due');
insert into public.consumer_push_sends (notification_id, event_type, subject_id, attempts, claimed_at, sent_at)
select n.id, 'bid_guest', (select id from bid_a), 1, now(), now()
  from public.consumer_notifications n where n.kind = 'bid_ended' and n.payload ->> 'key' = (select id from bid_a)::text;
select is(
  (select array_agg(d.payload ->> 'outcome') from public.wallet_bid_guest_pushes_due(false, 1000) d
    where d.payload ->> 'key' in ((select id from bid_a)::text, (select id from bid_b)::text)),
  array['failed'], 'a sent row is never due again');

select * from finish();
rollback;
