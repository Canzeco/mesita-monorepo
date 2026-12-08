-- MESITA-6197 — a signed credit line and a signed Credit Account agreement
-- survive a place delete: the foreign keys restrict, a BEFORE DELETE and a
-- BEFORE TRUNCATE trigger refuse outside mesita.reset, and admin_reset_database
-- still empties both. One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

select has_trigger('public', 'place_credit_lines', 'place_credit_lines_refuse_delete', 'place_credit_lines has its BEFORE DELETE guard');
select has_trigger('public', 'place_credit_lines', 'place_credit_lines_refuse_truncate', 'place_credit_lines has its BEFORE TRUNCATE guard');
select has_trigger('public', 'loyalty_cards_contracts', 'loyalty_cards_contracts_refuse_delete', 'loyalty_cards_contracts has its BEFORE DELETE guard');
select has_trigger('public', 'loyalty_cards_contracts', 'loyalty_cards_contracts_refuse_truncate', 'loyalty_cards_contracts has its BEFORE TRUNCATE guard');

select is(
  (select array_agg(conname::text order by conname) from pg_constraint
    where contype = 'f' and confdeltype = 'r' and confrelid = 'public.places'::regclass
      and conname in ('place_credit_lines_place_id_fkey', 'loyalty_cards_contracts_place_id_fkey')),
  array['loyalty_cards_contracts_place_id_fkey', 'place_credit_lines_place_id_fkey'],
  'both place_id foreign keys are ON DELETE RESTRICT'
);

insert into public.super_admins (email)
  select 'signed-guard-probe@mesita.test'
   where not exists (select 1 from public.super_admins);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a6197');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a6197');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016197', 'mesita-6197-signed', 'active', 'generating', 'MXN', 'Signed Guard Probe');
insert into public.place_credit_lines (id, place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
values ('00000000-0000-4000-8000-0000000c6197', '00000000-0000-4000-8000-000000016197', false, gen_random_uuid(),
        100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
        'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
        'approved', now(), now());
insert into public.loyalty_cards_contracts (id, place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-0000000d6197', '00000000-0000-4000-8000-000000016197',
        '00000000-0000-4000-8000-0000000a6197', 'owner',
        'package-2026-12', 'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b');

-- ━━━ outside the reset, the signatures stay ━━━

select throws_ok(
  $$delete from public.place_credit_lines where id = '00000000-0000-4000-8000-0000000c6197'$$,
  '55000', null, 'a DELETE of a signed credit line raises');
select throws_ok(
  $$delete from public.loyalty_cards_contracts where id = '00000000-0000-4000-8000-0000000d6197'$$,
  '55000', null, 'a DELETE of a signed Credit Account agreement raises');
select throws_ok(
  $$delete from public.places where id = '00000000-0000-4000-8000-000000016197'$$,
  '23503', null, 'a place with signatures cannot be deleted');
select throws_ok(
  $$truncate table public.place_credit_lines, public.loyalty_cards_contracts cascade$$,
  '55000', null, 'a TRUNCATE of the signatures raises');
select ok(
  exists (select 1 from public.place_credit_lines where id = '00000000-0000-4000-8000-0000000c6197')
    and exists (select 1 from public.loyalty_cards_contracts where id = '00000000-0000-4000-8000-0000000d6197')
    and exists (select 1 from public.places where id = '00000000-0000-4000-8000-000000016197'),
  'the refused statements left the place and both signatures in place'
);

-- ━━━ the reset still empties them, and the flag ends with the call ━━━

set constraints all immediate;

create temp table r as select public.admin_reset_database() as r;

select is((select r ->> 'ok' from r), 'true', 'the admin reset runs with signatures present');
select ok(
  not exists (select 1 from public.place_credit_lines) and not exists (select 1 from public.loyalty_cards_contracts),
  'the admin reset emptied both signature tables'
);
select throws_ok(
  $$truncate table public.place_credit_lines cascade$$,
  '55000', null, 'after the reset, a TRUNCATE of the signatures raises again');

select * from finish();

rollback;
