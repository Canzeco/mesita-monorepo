-- MESITA-3590, MESITA-4995, MESITA-6250 — admin_reset_database() refuses while LIVE money
-- is open or a Stripe row is live. Test-mode money does not block. It lists
-- what blocks it, changes nothing when it refuses,
-- and after a wipe leaves no auth.flow_state row pointing at a missing user
-- and names the Stripe ids it left behind.
--
-- The last block RUNS the wipe. This file is one transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(24);

insert into public.super_admins (email)
  select 'reset-guard-probe@mesita.test'
   where not exists (select 1 from public.super_admins);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000013590', 'mesita-3590-probe', 'active', 'generating', 'MXN', 'Reset Guard Probe');
update public.place_google set google_name = 'Reset Guard Probe' where place_id = '00000000-0000-4000-8000-000000013590';

-- ━━━ open money refuses ━━━

-- An open live Upgrade checkout (the fee invoice that stood here left with
-- MESITA-5423).
insert into public.premier_refill_purchases (id, place_id, tier, days, amount_cents, livemode, status)
  values ('00000000-0000-4000-8000-0000000f3590', '00000000-0000-4000-8000-000000013590', 1, 30, 1500, true, 'open');
-- A test-mode bill being paid is not live money and must not block.
insert into auth.users (id) values ('00000000-0000-4000-8000-00000b1e5452');
insert into public.consumers (id) values ('00000000-0000-4000-8000-00000b1e5452');
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote,
                              staff_key_hash, deadline_at, expires_at, tender, credit_cents, cash_cents, card_cents)
  values ('00000000-0000-4000-8000-0000000a3590', '00000000-0000-4000-8000-00000b1e5452', '00000000-0000-4000-8000-000000013590',
          false, 'mxn', 'accepted', 1, 1000, 0, '{}'::jsonb, repeat('a', 64), now() + interval '5 minutes',
          now() + interval '5 minutes', 'cash', 0, 1000, 0);

create temp table r1 as select public.admin_reset_database() as r;

select is((select r->>'ok' from r1), 'false', 'an open live Upgrade checkout refuses the reset');
select ok((select r->'refused' from r1) ? 'open_money', 'the refusal names open_money');
select ok(
  not (select r->'open_money' from r1) @> '[{"table": "pay_bills", "id": "00000000-0000-4000-8000-0000000a3590"}]'::jsonb,
  'a test-mode accepted bill is not open money'
);
select ok(
  (select r->'open_money' from r1)
    @> '[{"table": "premier_refill_purchases", "id": "00000000-0000-4000-8000-0000000f3590", "status": "open"}]'::jsonb,
  'the refusal lists the open row by table, id and status'
);
select ok(
  exists (select 1 from public.places where id = '00000000-0000-4000-8000-000000013590'),
  'a refused reset wipes nothing'
);

-- A live accepted bill holds the guest's credit: it blocks too.
update public.premier_refill_purchases set status = 'expired', livemode = false where id = '00000000-0000-4000-8000-0000000f3590';
update public.pay_bills set livemode = true where id = '00000000-0000-4000-8000-0000000a3590';
select ok(
  public.admin_reset_database()->'open_money' @> '[{"table": "pay_bills", "id": "00000000-0000-4000-8000-0000000a3590"}]'::jsonb,
  'an accepted live bill refuses the reset'
);
delete from public.pay_bills where id = '00000000-0000-4000-8000-0000000a3590';

-- A pending refund attempt is a Stripe refund in flight.
insert into public.wallet_purchases (id, place_id, amount_cents, currency, stripe_account_id, status, livemode)
  values ('00000000-0000-4000-8000-000000103590', '00000000-0000-4000-8000-000000013590', 10000, 'mxn', 'acct_test3590', 'failed', true);
insert into public.wallet_refund_attempts (id, purchase_id, amount_cents, status)
  values ('00000000-0000-4000-8000-000000113590', '00000000-0000-4000-8000-000000103590', 100, 'pending');
select ok(
  public.admin_reset_database()->'open_money' @> '[{"table": "wallet_refund_attempts", "id": "00000000-0000-4000-8000-000000113590", "status": "pending"}]'::jsonb,
  'a pending refund attempt refuses the reset'
);
update public.wallet_refund_attempts set status = 'failed' where id = '00000000-0000-4000-8000-000000113590';
update public.wallet_purchases set livemode = false where id = '00000000-0000-4000-8000-000000103590';

-- An open live voucher Checkout blocks too (the business plan's pledge leg
-- left with MESITA-5423).
insert into public.wallet_purchases (id, place_id, amount_cents, currency, stripe_account_id, status, livemode)
  values ('00000000-0000-4000-8000-000000123590', '00000000-0000-4000-8000-000000013590', 10000, 'mxn', 'acct_test3590', 'open', true);
select ok(
  public.admin_reset_database()->'open_money' @> '[{"table": "wallet_purchases", "id": "00000000-0000-4000-8000-000000123590", "status": "open"}]'::jsonb,
  'an open live voucher Checkout refuses the reset'
);
update public.wallet_purchases set livemode = false where id = '00000000-0000-4000-8000-000000123590';

-- ━━━ a live row in any livemode table refuses ━━━

update public.premier_refill_purchases set livemode = true, stripe_checkout_session_id = 'cs_live_3590'
 where id = '00000000-0000-4000-8000-0000000f3590';
select ok(
  public.admin_reset_database()->'livemode_rows' @> '[{"table": "premier_refill_purchases", "id": "00000000-0000-4000-8000-0000000f3590"}]'::jsonb,
  'a live Upgrade purchase that reached Stripe, even an expired one, refuses the reset'
);
update public.premier_refill_purchases set stripe_checkout_session_id = null
 where id = '00000000-0000-4000-8000-0000000f3590';

-- ━━━ a live Stripe row refuses ━━━

insert into auth.users (id) values ('00000000-0000-4000-8000-0000005e3590');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000005e3590');
insert into public.consumer_stripe_customers (consumer_id, livemode, stripe_customer)
  values ('00000000-0000-4000-8000-0000005e3590', true, 'cus_live3590');

-- MESITA-6250: a live signed credit line is an agreement, not a Stripe
-- object. Only the reset may delete it (MESITA-6197), so refusing on it
-- deadlocked the reset. It stays live through the wipe below.
insert into public.place_credit_lines (id, place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-0000000c6250', '00000000-0000-4000-8000-000000013590', true, gen_random_uuid(),
        100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now(), now());

-- MESITA-6530: a live Stripe Price is configuration the reset keeps.
insert into public.platform_stripe_prices (price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents)
  values ('place_create_cents', true, 'mesita_standard', 'price_live6530', 1000)
  on conflict (price_key, livemode) do update set stripe_price_id = excluded.stripe_price_id;

-- The live customer keeps the reset refused, so r2 wipes nothing.
create temp table r2 as select public.admin_reset_database() as r;

select ok((select r->'refused' from r2) ? 'livemode', 'a livemode customer refuses the reset');
select ok(
  (select r->'livemode_rows' from r2) @> '[{"table": "consumer_stripe_customers", "id": "cus_live3590"}]'::jsonb,
  'the refusal lists the live Stripe id'
);
-- MESITA-6250: an expired live checkout that never reached Stripe took no
-- money and strands nothing.
select ok(
  not (select r->'livemode_rows' from r2) @> '[{"table": "premier_refill_purchases"}]'::jsonb,
  'a live expired Upgrade with no Stripe id does not refuse the reset'
);
select ok(
  not (select r->'livemode_rows' from r2) @> '[{"table": "place_credit_lines"}]'::jsonb,
  'a live approved credit line does not refuse the reset'
);
select ok(
  not (select r->'livemode_rows' from r2) @> '[{"table": "platform_stripe_prices"}]'::jsonb,
  'a live Stripe Price does not refuse the reset (a preserved table strands nothing)'
);
update public.premier_refill_purchases set livemode = false where id = '00000000-0000-4000-8000-0000000f3590';

-- ━━━ the wipe: flow_state orphans go, Stripe ids come back ━━━

update public.consumer_stripe_customers set livemode = false, stripe_customer = 'cus_test3590'
 where consumer_id = '00000000-0000-4000-8000-0000005e3590';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode)
  values ('00000000-0000-4000-8000-000000013590', 'acct_test3590', false);
insert into auth.flow_state (id, user_id, provider_type, authentication_method)
  values ('00000000-0000-4000-8000-0000000d3590', '00000000-0000-4000-8000-0000000e3590', 'google', 'oauth'),
         ('00000000-0000-4000-8000-0000000d3591', null, 'google', 'oauth');

update public.premier_refill_purchases
   set status = 'open', livemode = false
 where id = '00000000-0000-4000-8000-0000000f3590';

-- This test writes pay_bills earlier in its one transaction, which queues the
-- deferred bill_realtime triggers; Postgres refuses to truncate a table with
-- queued events. A real reset is one RPC that writes no bill first.
set constraints all immediate;

create temp table r3 as select public.admin_reset_database() as r;

select is((select r->>'ok' from r3), 'true', 'an open test-mode Upgrade checkout and a live credit line do not block the reset');
select ok(
  not exists (select 1 from public.place_credit_lines where id = '00000000-0000-4000-8000-0000000c6250'),
  'the reset wiped the live credit line'
);
select ok(
  not exists (select 1 from public.places where id = '00000000-0000-4000-8000-000000013590'),
  'the reset wiped the probe place'
);
select is_empty(
  $$select 1 from auth.flow_state f
     where f.user_id is null
        or not exists (select 1 from auth.users u where u.id = f.user_id)$$,
  'no auth.flow_state row points at a missing user after the reset'
);
select cmp_ok((select (r->>'deleted_flow_states')::int from r3), '>=', 2, 'the reset counts the flow_state rows it deleted');
select ok(
  (select r->'stripe_left_behind'->'connected_accounts' from r3) ? 'acct_test3590',
  'the reset returns the connected account it left in Stripe'
);
select ok(
  (select r->'stripe_left_behind'->'customers' from r3) ? 'cus_test3590',
  'the reset returns the customer it left in Stripe'
);
select ok(
  exists (select 1 from public.platform_stripe_prices where stripe_price_id = 'price_live6530'),
  'the reset keeps platform_stripe_prices'
);
select is(public.consumer_code_generate(), '0000-0000', 'guest codes start again at 0000-0000 (consumer_code_seq, MESITA-5453)');

-- MESITA-6530: a code already stored (a seed that bypassed the sequence) is
-- skipped, never a 500.
insert into auth.users (id) values ('00000000-0000-4000-8000-000000006530');
insert into public.consumers (id, code) values ('00000000-0000-4000-8000-000000006530', '0000-0001');
select is(public.consumer_code_generate(), '0000-0002', 'a taken guest code is skipped');

select * from finish();

rollback;
