-- MESITA-6197 — currency casing is one rule per side and the database holds
-- it: places and the credit side (place_credit_lines, credit_limit_defaults,
-- loyalty_cards_contracts) carry ISO upper case; the wallet side carries
-- Stripe's lower case. A place in 'mxn' would never match its credit lines
-- (place_credit_lines_live compares them), so it is refused at the door.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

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
  $$insert into public.credit_limit_defaults (currency, limit_cents) values ('mxn', 1)$$,
  '23514', null, 'a credit default in lower-case currency is refused');
select throws_ok(
  $$insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256, currency)
    values ('00000000-0000-4000-8000-000000026197', '00000000-0000-4000-8000-0000000a6197', 'owner', 'package-2026-12',
            'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b', 'mxn')$$,
  '23514', null, 'a signed agreement in lower-case currency is refused');

select * from finish();

rollback;
