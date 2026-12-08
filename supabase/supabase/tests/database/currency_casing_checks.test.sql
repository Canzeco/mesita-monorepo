-- MESITA-6197, MESITA-6213 — currency casing, held by the database: places
-- carry ISO upper case (the place's own attribute); every money table, the
-- wallet side and the credit side (place_credit_lines, credit_limit_defaults,
-- loyalty_cards_contracts) alike, carries Stripe's lower case, and money
-- functions read places.currency through lower(). wallet_place_outstanding
-- refuses any other spelling instead of answering 0, which would overstate a
-- place's credit room. One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a6197');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a6197');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000026197', 'mesita-6197-currency', 'active', 'generating', 'MXN', 'Currency Probe');

select throws_ok(
  $$update public.places set currency = 'mxn' where id = '00000000-0000-4000-8000-000000026197'$$,
  '23514', null, 'a place in lower-case currency is refused');
select throws_ok(
  $$update public.places set currency = 'MX' where id = '00000000-0000-4000-8000-000000026197'$$,
  '23514', null, 'a place in a two-letter currency is refused');
select lives_ok(
  $$update public.places set currency = 'USD' where id = '00000000-0000-4000-8000-000000026197'$$,
  'a place in upper-case ISO currency is accepted');

select throws_ok(
  $$update public.places set lat = 400 where id = '00000000-0000-4000-8000-000000026197'$$,
  '23514', null, 'a latitude past 90 is refused');
select throws_ok(
  $$update public.places set lng = -181 where id = '00000000-0000-4000-8000-000000026197'$$,
  '23514', null, 'a longitude past 180 is refused');
select throws_ok(
  $$update public.places set timezone = 'Mars/Base' where id = '00000000-0000-4000-8000-000000026197'$$,
  '23514', null, 'a time zone Postgres does not know is refused');
select lives_ok(
  $$update public.places set timezone = 'America/Monterrey', lat = 25.67, lng = -100.31 where id = '00000000-0000-4000-8000-000000026197'$$,
  'a real time zone and in-range coordinates are accepted');

select throws_ok(
  $$insert into public.credit_limit_defaults (currency, limit_cents) values ('AUD', 1)$$,
  '23514', null, 'a credit default in upper-case currency is refused');
select lives_ok(
  $$insert into public.credit_limit_defaults (currency, limit_cents) values ('aud', 1)
      on conflict (currency) do nothing$$,
  'a credit default in lower-case currency is accepted');
select is(
  (select count(*)::integer from public.credit_limit_defaults where currency !~ '^[a-z]{3}$'), 0,
  'every stored credit default is lower case');
select throws_ok(
  $$insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256, currency)
    values ('00000000-0000-4000-8000-000000026197', '00000000-0000-4000-8000-0000000a6197', 'owner', 'package-2026-12',
            'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b', 'MXN')$$,
  '23514', null, 'a signed agreement in upper-case currency is refused');

select throws_ok(
  $$select public.wallet_place_outstanding('00000000-0000-4000-8000-000000026197', 'MXN', false)$$,
  '22023', null, 'outstanding refuses an upper-case currency instead of answering 0');
select is(
  public.wallet_place_outstanding('00000000-0000-4000-8000-000000026197', 'mxn', false), 0,
  'outstanding answers in the stored case');

select * from finish();

rollback;
