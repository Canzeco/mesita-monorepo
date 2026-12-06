-- MESITA-5709 — The Credit Account text is stored and versioned. The seed is
-- the text places signed, byte for byte; a stored version is never updated,
-- deleted or truncated; a new text is a new row, and the newest row is the
-- current version; the table is Edge Functions only.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

-- ━━━ The seed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select sha256 from public.credit_account_terms where version = 'package-2026-12'),
  'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b',
  'package-2026-12 is seeded with the sha256 every stored signature carries');

select is(
  (select encode(sha256(convert_to(text, 'UTF8')), 'hex') from public.credit_account_terms where version = 'package-2026-12'),
  'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b',
  'and its text hashes to it');

select ok(
  exists (select 1 from public.admin_reset_preserve where table_name = 'credit_account_terms'),
  'the signed texts survive admin_reset_database');

-- ━━━ A stored version is frozen ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$update public.credit_account_terms set created_by = 'someone' where version = 'package-2026-12'$$,
  '55000', null, 'an update of a stored version is refused');

select throws_ok(
  $$update public.credit_account_terms
       set text = text || ' ', sha256 = encode(sha256(convert_to(text || ' ', 'UTF8')), 'hex')
     where version = 'package-2026-12'$$,
  '55000', null, 'a reword with a matching sha256 is refused too');

select throws_ok(
  $$delete from public.credit_account_terms where version = 'package-2026-12'$$,
  '55000', null, 'a delete of a stored version is refused');

select throws_ok(
  $$truncate public.credit_account_terms$$,
  '55000', null, 'a truncate is refused');

select throws_ok(
  $$insert into public.credit_account_terms (version, text, sha256, created_by)
    values ('package-bad', 'some text', repeat('a', 64), 'MESITA-5709')$$,
  '23514', null, 'a sha256 that is not the text''s is refused');

-- ━━━ A new version is a new row, and the newest is current ━━━━━━━━━━━━━━━━

insert into public.credit_account_terms (version, text, sha256, created_by)
values ('package-2027-01', 'Mesita credits agreement (version package-2027-01).',
        encode(sha256(convert_to('Mesita credits agreement (version package-2027-01).', 'UTF8')), 'hex'), 'MESITA-5709');

select is(
  (select version from public.credit_account_terms order by seq desc limit 1),
  'package-2027-01', 'the newest row is the current version (what readCurrentTerms reads)');

select is(
  (select sha256 from public.credit_account_terms where version = 'package-2026-12'),
  'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b',
  'the older version stays as signed');

-- A place signed at the older version keeps its row as it was: the read, not
-- the database, makes it unsigned.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5709');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5709');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015709', 'mesita-5709-terms', 'active', 'generating', 'MXN', 'Terms Probe');
-- The signer is a foreign key to auth.users (MESITA-6196).
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5709') on conflict (id) do nothing;
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000015709', '00000000-0000-4000-8000-0000000a5709', 'owner',
        'package-2026-12', 'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b');

select is(
  (select array[terms_version, (ended_at is null)::text] from public.loyalty_cards_contracts
    where place_id = '00000000-0000-4000-8000-000000015709'),
  array['package-2026-12', 'true'],
  'a signature at the older version is untouched by the new one');

-- ━━━ Edge Functions only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.credit_account_terms', 'select')
  and not has_table_privilege('authenticated', 'public.credit_account_terms', 'select'),
  'clients read nothing');

select ok(
  not has_table_privilege('service_role', 'public.credit_account_terms', 'update')
  and not has_table_privilege('service_role', 'public.credit_account_terms', 'delete'),
  'the service role may read and insert, never update or delete');

select * from finish();
rollback;
