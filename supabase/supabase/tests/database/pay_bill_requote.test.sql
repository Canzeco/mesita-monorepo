-- MESITA-5422 — a Prepay bought from the bill re-prices the live bill at once
-- (pay_bill_requote): the new credit shows on both screens, the waiter's
-- half of the handshake is cleared because the amount moved, Pay at the new
-- version goes through, and nothing moves when the quote is the same.
begin;
create extension if not exists pgtap with schema public;
select plan(10);

insert into auth.users (id) values ('00000000-0000-4000-8000-000000015422');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-000000015422', 'Guest');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-00000a015422', 'mesita-5422-a', 'active', 'generating', 'MXN', 'Requote Place'),
  ('00000000-0000-4000-8000-00000a025422', 'mesita-5422-b', 'active', 'generating', 'MXN', 'Other Place');
update public.place_google set google_name = 'Requote Place' where place_id = '00000000-0000-4000-8000-00000a015422';
update public.place_google set google_name = 'Other Place' where place_id = '00000000-0000-4000-8000-00000a025422';
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-00000a015422', 'acct_test_5422', false, true);

-- One paid MX$200 voucher (+ MX$20 bonus), both available now.
create function pg_temp.credit(p_n integer) returns void language plpgsql as $$
declare id uuid := ('00000000-0000-4000-8000-00000b' || lpad(p_n::text, 2, '0') || '5422')::uuid;
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                       voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (id, '00000000-0000-4000-8000-000000015422', '00000000-0000-4000-8000-00000a015422', 20000, 'mxn', 'open',
          'acct_test_5422', 'voucher_200', 2000, 0, 'cs_test_5422_' || p_n);
  perform public.wallet_credit_purchase(id, 'pi_test_5422_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
end $$;
-- The guest's QR code (MESITA-5505: the only line that knows its table).
create function pg_temp.code(p_consumer uuid, p_hash text) returns jsonb language sql as $$
  select public.pay_guest_code_set(p_consumer, p_hash); $$;
create function pg_temp.bill() returns public.pay_bills language sql as $$
  select * from public.pay_bills where consumer_id = '00000000-0000-4000-8000-000000015422'; $$;

select pg_temp.credit(1);
select pg_temp.code('00000000-0000-4000-8000-000000015422', repeat(md5('qr5422'), 2));
select public.pay_bill_send(
  (public.pay_bill_open(repeat(md5('qr5422'), 2), null, '00000000-0000-4000-8000-00000a015422', 'mxn', false, repeat('d', 64))->>'bill_id')::uuid,
  '00000000-0000-4000-8000-00000a015422', 0, 50000, 5000, repeat('d', 64), 15, now());

select is(((pg_temp.bill()).quote->>'credit_cents')::integer, 22000, 'the sent bill uses the MX$220 the guest holds');
select is(public.pay_bill_requote('00000000-0000-4000-8000-000000015422', '00000000-0000-4000-8000-00000a015422'), 0,
  'nothing new: nothing re-priced');
select is((pg_temp.bill()).version, 1, 'and the version stays');

-- The waiter already tapped "Guest paid me" at version 1; then the Prepay lands.
update public.pay_bills set received_version = 1, received_at = now(), received_key_hash = repeat('d', 64)
 where consumer_id = '00000000-0000-4000-8000-000000015422';
select pg_temp.credit(2);
select is(public.pay_bill_requote('00000000-0000-4000-8000-000000015422', '00000000-0000-4000-8000-00000a015422'), 1,
  'a new credit re-prices the live bill');
select is((pg_temp.bill()).quote->>'credit_cents' || ':' || ((pg_temp.bill()).quote->>'outside_cents'), '44000:11000',
  'both screens read the new credit: MX$440, MX$110 left with the tip');
select is((pg_temp.bill()).version || ':' || coalesce((pg_temp.bill()).received_version::text, 'cleared'), '2:cleared',
  'version + 1, and the waiter confirms the new amount again');
select is(public.pay_bill_requote('00000000-0000-4000-8000-000000015422', '00000000-0000-4000-8000-00000a025422'), 0,
  'another place''s credit never touches this bill');
select is(public.pay_bill_accept((pg_temp.bill()).id, '00000000-0000-4000-8000-000000015422', 2, repeat('a', 64))->>'outcome',
  'accepted', 'Pay at the re-priced version goes through the first time');
select is(public.pay_bill_requote('00000000-0000-4000-8000-000000015422', '00000000-0000-4000-8000-00000a015422'), 0,
  'an accepted bill is never re-priced');
select ok(not has_function_privilege('anon', 'public.pay_bill_requote(uuid, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.pay_bill_requote(uuid, uuid, timestamptz)', 'execute'),
  'only the service role calls it');

select * from finish();
rollback;
