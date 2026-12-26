-- MESITA-6765 — An Accept that never finishes frees the bid (money: an Accept
-- charges the guest's card off-session). The settle cron releases a bid's
-- purchase still unpaid 2 minutes after it opened, `bid_place:accept_timeout`;
-- and the minute cron (wallet_bids_expire) returns an accepting bid whose
-- purchase is needs_review and never paid to live, or expired past its time,
-- so accepting always has an exit. A paid purchase still wins the bid.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

-- Guests a (needs_review, in time), b (needs_review, past its time),
-- c (paid), d (released by the settle cron's timeout); places 1 (the one
-- accepting) and 2 (a bid goes to two places at least), each with an
-- approved MX$10,000 line.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6765'), ('00000000-0000-4000-8000-0000000b6765'),
  ('00000000-0000-4000-8000-0000000c6765'), ('00000000-0000-4000-8000-0000000d6765');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a6765'), ('00000000-0000-4000-8000-0000000b6765'),
  ('00000000-0000-4000-8000-0000000c6765'), ('00000000-0000-4000-8000-0000000d6765');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016765', 'mesita-6765-one', 'active', 'generating', 'MXN', 'Timeout Probe One'),
  ('00000000-0000-4000-8000-000000026765', 'mesita-6765-two', 'active', 'generating', 'MXN', 'Timeout Probe Two');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  ('00000000-0000-4000-8000-000000016765', 'acct_test_6765a', false, true),
  ('00000000-0000-4000-8000-000000026765', 'acct_test_6765b', false, true);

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
  perform public.admin_decide_credit_line(v_line, 'approve', null, '00000000-0000-4000-8000-0000000a6765', 'standard');
  return public.place_credit_line_accept(v_line, p_place, false, 18, current_date, 'ecb', 1000000,
                                         'credit-2026-12-2', '00000000-0000-4000-8000-0000000a6765', null, null, null);
end
$$;
select pg_temp.line('00000000-0000-4000-8000-000000016765');
select pg_temp.line('00000000-0000-4000-8000-000000026765');

create or replace function pg_temp.send(p_guest text, p_request text) returns uuid language sql as $$
  select (public.wallet_bid_open(p_guest::uuid, p_request::uuid, 20000,
    array['00000000-0000-4000-8000-000000016765'::uuid, '00000000-0000-4000-8000-000000026765'::uuid],
    'pm_test6765card', false, false, 'mxn') ->> 'bid_id')::uuid
$$;
create or replace function pg_temp.accept(p_bid uuid, p_place text default '00000000-0000-4000-8000-000000016765')
returns jsonb language sql as $$
  select public.wallet_bid_accept_open(p_bid, p_place::uuid, 'acct_test_6765')
$$;
create or replace function pg_temp.purchase(p_bid uuid) returns uuid language sql as $$
  select purchase_id from public.wallet_bids where id = p_bid
$$;

create temp table bid_a as select pg_temp.send('00000000-0000-4000-8000-0000000a6765', '00000000-0000-4000-8000-00000000a765') as id;
select pg_temp.accept((select id from bid_a));
update public.wallet_purchases set status = 'needs_review', stripe_error = 'give_up'
 where id = pg_temp.purchase((select id from bid_a));

create temp table bid_b as select pg_temp.send('00000000-0000-4000-8000-0000000b6765', '00000000-0000-4000-8000-00000000b765') as id;
select pg_temp.accept((select id from bid_b));
update public.wallet_purchases set status = 'needs_review', stripe_error = 'give_up'
 where id = pg_temp.purchase((select id from bid_b));
update public.wallet_bids set created_at = now() - interval '20 minutes', expires_at = now() - interval '5 minutes'
 where id = (select id from bid_b);

create temp table bid_c as select pg_temp.send('00000000-0000-4000-8000-0000000c6765', '00000000-0000-4000-8000-00000000c765') as id;
select pg_temp.accept((select id from bid_c));
update public.wallet_purchases set status = 'paid', paid_at = now()
 where id = pg_temp.purchase((select id from bid_c));

create temp table bid_d as select pg_temp.send('00000000-0000-4000-8000-0000000d6765', '00000000-0000-4000-8000-00000000d765') as id;
select pg_temp.accept((select id from bid_d));
update public.wallet_purchases set status = 'failed', stripe_error = 'bid_place:accept_timeout'
 where id = pg_temp.purchase((select id from bid_d));

select public.wallet_bids_expire();

select is((select array[status, accepted_place_id::text, purchase_id::text, failure_code, ended_at::text]
             from public.wallet_bids where id = (select id from bid_a)),
  array['live', null, null, null, null]::text[],
  'accepting on a purchase given up unpaid (needs_review) goes back to live before its time');
select is((select status from public.wallet_bids where id = (select id from bid_b)), 'expired',
  'and reads expired past its time, never failed');
select is((select status from public.wallet_bids where id = (select id from bid_c)), 'accepted',
  'accepting on a paid purchase is accepted, as before');
select is((select array[status, failure_code] from public.wallet_bids where id = (select id from bid_d)),
  array['live', null], 'the settle cron''s accept_timeout release puts the bid back to live, never failed');
-- Another place: the unpaid needs_review row still holds this guest's
-- purchases at place 1 for 24 hours (wallet_open_purchase, MESITA-5906).
select is(pg_temp.accept((select id from bid_a), '00000000-0000-4000-8000-000000026765') ->> 'status', 'accepting',
  'another place can accept the freed bid');
select is((select count(*)::int from public.wallet_purchases
            where consumer_id = '00000000-0000-4000-8000-0000000a6765' and voucher = 'bid'), 2,
  'on a new purchase row beside the one given up');

-- A needs_review purchase that was paid still wins the bid.
update public.wallet_purchases set status = 'needs_review', paid_at = now()
 where id = pg_temp.purchase((select id from bid_a));
select public.wallet_bids_expire();
select is((select status from public.wallet_bids where id = (select id from bid_a)), 'accepted',
  'accepting on a needs_review purchase that was paid is accepted, never freed');

select * from finish();
rollback;
