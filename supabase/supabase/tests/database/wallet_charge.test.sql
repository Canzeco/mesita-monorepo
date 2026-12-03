-- MESITA-3306 — W2c: a charge try names its kind. The charge table itself
-- went in MESITA-5353, its sweep in MESITA-5458 (the settle cron calls
-- wallet_expire_outside).

begin;

create extension if not exists pgtap with schema public;

select plan(4);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a3306');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a3306');
insert into public.place_profiles (id, google_name) values
  ('00000000-0000-4000-8000-000000013306', 'Charge Probe One'),
  ('00000000-0000-4000-8000-000000023306', 'Charge Probe Two');
insert into public.places (id, slug, state, content_state, currency) values
  ('00000000-0000-4000-8000-000000013306', 'mesita-3306-probe-one', 'active', 'generating', 'MXN'),
  ('00000000-0000-4000-8000-000000023306', 'mesita-3306-probe-two', 'active', 'generating', 'MXN');

-- ━━━ Shape ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$insert into public.place_charge_tries (place_id, addr_hash, kind) values ('00000000-0000-4000-8000-000000013306', 'a', 'robot')$$,
  '23514', null,
  'a try is staff or guest'
);

select throws_ok(
  $$insert into public.place_charge_tries (place_id, addr_hash) values ('00000000-0000-4000-8000-000000013306', 'a')$$,
  '23502', null,
  'every writer names the kind'
);

-- ━━━ The charges are gone (MESITA-5353, MESITA-5458) ━━━━━━━━━━━━━━━━━━━━━━━━━━

select hasnt_function('public', 'place_charges_sweep', 'the charge sweep is gone; the settle cron calls wallet_expire_outside');

select hasnt_table('public', 'place_charges', 'the waiter''s charge table is gone');

select * from finish();
rollback;
