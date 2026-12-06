-- MESITA-6200 (money, auth) — the settle batch leaves a bill's credit-only
-- hold to the bill (it has no Checkout session; the cron released it as
-- no_session while the bill was open), a fee never exceeds its amount and a
-- fee refund never exceeds its fee, the Instagram token lives in Vault and
-- never in the table.

begin;

create extension if not exists pgtap with schema public;

select plan(14);

-- ── Fixtures ──
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016200', 'mesita-6200-db-hardening', 'active', 'generating', 'MXN', 'Hardening Probe');
update public.place_google set google_name = 'Hardening Probe' where place_id = '00000000-0000-4000-8000-000000016200';

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '6200')::uuid; $$;
-- A guest with MX$220 of credit at the place (MX$200 paid + MX$20 bonus).
create function pg_temp.arrives(p_n integer) returns void language plpgsql as $$
declare g uuid := pg_temp.guest(p_n);
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (g, g, '00000000-0000-4000-8000-000000016200', 20000, 'mxn', 'open', 'acct_test_6200',
          'voucher_200', 2000, 1000, 'cs_test_6200_' || p_n);
  perform public.wallet_credit_purchase(g, 'pi_test_6200_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
end $$;
-- A sent bill for the guest (a fresh QR each time).
create function pg_temp.sent(p_n integer, p_k integer, p_bill integer, p_tip integer) returns uuid language plpgsql as $$
declare h text := repeat(md5('qr6200-' || p_n || '-' || p_k), 2); o jsonb;
begin
  perform public.pay_code_set(pg_temp.guest(p_n), h);
  o := public.pay_bill_open(h, null, '00000000-0000-4000-8000-000000016200', 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, '00000000-0000-4000-8000-000000016200', 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.pay(p_n integer, p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_accept(p_bill, pg_temp.guest(p_n), 1, repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.take(p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_receive(p_bill, '00000000-0000-4000-8000-000000016200', 1, repeat('e', 64)); $$;
create function pg_temp.waiter_ends(p_bill uuid) returns jsonb language plpgsql as $$
begin
  return public.pay_bill_end(p_bill, 'waiter', '00000000-0000-4000-8000-000000016200', null);
end $$;
-- What the guest was told about a bill: rows|amount|credit|currency|place.
create function pg_temp.told(p_bill uuid) returns text language sql as $$
  select count(*)::text || '|' || coalesce(max(n.payload ->> 'amount_cents'), '-') || '|'
         || coalesce(max(n.payload ->> 'credit_cents'), '-') || '|'
         || coalesce(max(n.payload ->> 'currency'), '-') || '|'
         || coalesce(max(n.payload ->> 'place_name'), '-')
    from public.consumer_notifications n
   where n.kind = 'bill_paid' and n.payload ->> 'key' = p_bill::text; $$;


create temp table s (k text primary key, id uuid);

-- ━━━ The settle batch ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.arrives(1);
insert into s select 'bill', pg_temp.sent(1, 1, 12345, 0);
select is((select pg_temp.pay(1, id)->>'status' from s where k = 'bill'), 'opening', 'the guest''s Pay holds the bill''s credit');
select is(
  (select w.status || ':' || w.outside_cents || ':' || w.credit_cents from public.wallet_payments w where w.bill_id = (select id from s where k = 'bill')),
  'open:0:12345',
  'the hold is an open payment of the bill with no outside part and no Checkout');
select is(
  (select count(*)::int from public.wallet_settle_batch(100) b where b.id = (select w.id from public.wallet_payments w where w.bill_id = (select id from s where k = 'bill'))),
  0,
  'the Stripe cron never takes a bill''s credit hold');
select is(
  (select w.status || ':' || w.settle_tries from public.wallet_payments w where w.bill_id = (select id from s where k = 'bill')),
  'open:0',
  'and it neither bumped its tries nor released it');

-- A payment that belongs to no bill is still handed out.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a6201');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a6201', 'Card') on conflict do nothing;
insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, stripe_account_id)
values ('00000000-0000-4000-8000-0000000b6201', '00000000-0000-4000-8000-0000000a6201', '00000000-0000-4000-8000-000000016200',
        1000, 0, 1000, 'mxn', 'open', 'acct_test_6200');
select is(
  (select count(*)::int from public.wallet_settle_batch(100) b where b.id = '00000000-0000-4000-8000-0000000b6201'),
  1,
  'a card payment with no bill is still handed to the cron');

-- ━━━ Fees stay inside the amount, refunds inside the fee ━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, stripe_account_id,
                                        application_fee_cents, fee_refunded_cents)
    values ('00000000-0000-4000-8000-0000000a6201', '00000000-0000-4000-8000-000000016200', 1000, 0, 1000, 'mxn', 'failed', 'acct_test_6200', 500, 501)$$,
  '23514', 'new row for relation "wallet_payments" violates check constraint "wallet_payments_fee_refunded_within_fee_chk"',
  'a payment''s fee refund cannot exceed its fee');
select throws_ok(
  $$insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, stripe_account_id,
                                        application_fee_cents)
    values ('00000000-0000-4000-8000-0000000a6201', '00000000-0000-4000-8000-000000016200', 1000, 0, 1000, 'mxn', 'failed', 'acct_test_6200', 1001)$$,
  '23514', 'new row for relation "wallet_payments" violates check constraint "wallet_payments_fee_within_amount_chk"',
  'a payment''s fee cannot exceed its amount');
select throws_ok(
  $$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents,
                                         application_fee_cents, fee_refunded_cents, stripe_checkout_session_id)
    values ('00000000-0000-4000-8000-0000000a6201', '00000000-0000-4000-8000-000000016200', 20000, 'mxn', 'failed', 'acct_test_6200', 'voucher_200', 2000,
            1000, 1001, 'cs_test_6200_a')$$,
  '23514', 'new row for relation "wallet_purchases" violates check constraint "wallet_purchases_fee_refunded_within_fee_chk"',
  'a purchase''s fee refund cannot exceed its fee');
select throws_ok(
  $$insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents,
                                         application_fee_cents, stripe_checkout_session_id)
    values ('00000000-0000-4000-8000-0000000a6201', '00000000-0000-4000-8000-000000016200', 20000, 'mxn', 'failed', 'acct_test_6200', 'voucher_200', 2000,
            20001, 'cs_test_6200_b')$$,
  '23514', 'new row for relation "wallet_purchases" violates check constraint "wallet_purchases_fee_within_amount_chk"',
  'a purchase''s fee cannot exceed its amount');
select lives_ok(
  $$update public.wallet_payments set application_fee_cents = 500, fee_refunded_cents = 500 where id = '00000000-0000-4000-8000-0000000b6201'$$,
  'a fee refunded in full is inside its fee');

-- ━━━ The Instagram token ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_function_privilege('anon', 'public.service_instagram_token()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.service_instagram_token()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.service_instagram_token_set(text, timestamptz)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.service_instagram_token_set(text, timestamptz)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.service_instagram_token()', 'EXECUTE')
    and has_function_privilege('service_role', 'public.service_instagram_token_set(text, timestamptz)', 'EXECUTE'),
  'only the service role reads or writes the Instagram token');

delete from vault.secrets where name = 'meta_instagram_access_token';
delete from public.meta_instagram_token;
select public.service_instagram_token_set('ig_token_one', '2027-03-01T00:00:00Z');
select is(public.service_instagram_token(), 'ig_token_one', 'the token is read back from Vault');
select is(
  (select access_token is null and expires_at = '2027-03-01T00:00:00Z' from public.meta_instagram_token where id),
  true,
  'the table keeps the expiry and no token');

-- A refresh an older function wrote in plain text moves into Vault and leaves the table.
delete from vault.secrets where name = 'meta_instagram_access_token';
update public.meta_instagram_token set access_token = 'ig_token_plain' where id;
-- (Two statements: a check in the same statement would read the row before the function's update.)
create temp table ig_probe as select public.service_instagram_token() as t;
select is(
  (select t from ig_probe) || ':' || coalesce((select access_token from public.meta_instagram_token where id), 'none'),
  'ig_token_plain:none',
  'a plain-text token is moved into Vault and the column is emptied');

select * from finish();

rollback;
