-- MESITA-6195 — a place's signed Credits agreement and signed credit lines
-- outlive a place delete, and a plain DELETE on the agreement is refused
-- (unless mesita.reset is on, which admin_reset_database sets for its wipe).
-- A guest with a place-creation payment can be deleted: the payment keeps
-- its row with no owner.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000f6196'),
  ('00000000-0000-4000-8000-0000000c6196');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000c6196');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016196', 'mesita-6195-signed', 'active', 'generating', 'MXN', 'Signed Records Probe');
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
  values ('00000000-0000-4000-8000-000000016196', '00000000-0000-4000-8000-0000000f6196', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
  values ('00000000-0000-4000-8000-000000016196', false, '00000000-0000-4000-8000-0000000a6196', 'mxn', 'manual', 10000000,
          500, 500, 500, 'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());

-- ━━━ The agreement ━━━

select throws_ok(
  $$delete from public.loyalty_cards_contracts where place_id = '00000000-0000-4000-8000-000000016196'$$,
  '55000', null,
  'a plain DELETE on a signed agreement is refused'
);
select throws_ok(
  $$delete from public.places where id = '00000000-0000-4000-8000-000000016196'$$,
  '23503', null,
  'deleting a place that signed an agreement is refused, not cascaded'
);

-- ━━━ The credit lines ━━━

-- The agreement goes only with the reset flag on (a one-off cleanup).
select set_config('mesita.reset', 'on', true);
delete from public.loyalty_cards_contracts where place_id = '00000000-0000-4000-8000-000000016196';
select set_config('mesita.reset', 'off', true);
select is_empty(
  $$select 1 from public.loyalty_cards_contracts where place_id = '00000000-0000-4000-8000-000000016196'$$,
  'with mesita.reset on, the agreement goes (the admin reset path)'
);

select throws_ok(
  $$delete from public.places where id = '00000000-0000-4000-8000-000000016196'$$,
  '23503', null,
  'deleting a place that has signed credit lines is refused, not cascaded'
);
select is(
  (select count(*)::integer from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000016196'),
  1, 'and the credit line is still there'
);
select set_config('mesita.reset', 'on', true);  -- credit lines are signed records too (MESITA-6197)
delete from public.place_credit_lines where place_id = '00000000-0000-4000-8000-000000016196';
select set_config('mesita.reset', 'off', true);
delete from public.places where id = '00000000-0000-4000-8000-000000016196';
select is(
  (select count(*)::integer from public.places where id = '00000000-0000-4000-8000-000000016196'),
  0, 'a place with neither can be deleted'
);

-- ━━━ A place-creation payment outlives its guest ━━━

insert into public.place_creation_payments (id, consumer_id, google_place_id, amount_cents, livemode)
  values ('00000000-0000-4000-8000-0000000b6196', '00000000-0000-4000-8000-0000000c6196', 'g_6195', 500, false);
delete from public.consumers where id = '00000000-0000-4000-8000-0000000c6196';
select is(
  (select count(*)::integer from public.place_creation_payments where id = '00000000-0000-4000-8000-0000000b6196'),
  1, 'deleting the guest keeps the payment row'
);
select is(
  (select consumer_id from public.place_creation_payments where id = '00000000-0000-4000-8000-0000000b6196'),
  null, 'with no owner'
);

select ok(
  exists (select 1 from pg_trigger where tgrelid = 'public.loyalty_cards_contracts'::regclass
             and tgname = 'loyalty_cards_contracts_refuse_delete')
    and not has_table_privilege('authenticated', 'public.loyalty_cards_contracts', 'DELETE'),
  'the agreement has its BEFORE DELETE guard and no client role can delete it'
);

select * from finish();

rollback;
