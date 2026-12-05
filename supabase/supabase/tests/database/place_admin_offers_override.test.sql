-- MESITA-5557 — Mesita's offers override on place_settings: two switches
-- that start not set at every place, one stamp (who, when, a note of at most
-- 500 characters), EF-only (no client role reads or writes them), and a
-- write of them leaves the owner's switches as they were.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f5557');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015557', 'mesita-5557-probe', 'active', 'generating', 'MXN', 'Override Probe');

select has_column('public', 'place_settings', 'admin_vouchers_off', 'the vouchers switch exists');
select has_column('public', 'place_settings', 'admin_pay_off', 'the Pay Bill switch exists');
select col_not_null('public', 'place_settings', 'admin_vouchers_off', 'the vouchers switch is never null');
select col_not_null('public', 'place_settings', 'admin_pay_off', 'the Pay Bill switch is never null');

select is(
  (select count(*)::int from public.place_settings where admin_vouchers_off or admin_pay_off), 0,
  'after the migration no place is switched off by Mesita');
select is(
  (select array[admin_vouchers_off, admin_pay_off] from public.place_settings
    where place_id = '00000000-0000-4000-8000-000000015557'),
  array[false, false],
  'a new place starts with both switches not set');

-- The write admin-place-offers-set makes: the switches and the stamp only.
create temp table before_5557 as
  select to_jsonb(s) - 'admin_vouchers_off' - 'admin_pay_off' - 'admin_offers_by' - 'admin_offers_at' - 'admin_offers_note' as owner
    from public.place_settings s where place_id = '00000000-0000-4000-8000-000000015557';
update public.place_settings
   set admin_vouchers_off = true, admin_pay_off = true,
       admin_offers_by = '00000000-0000-4000-8000-0000000f5557', admin_offers_at = now(), admin_offers_note = 'Closing'
 where place_id = '00000000-0000-4000-8000-000000015557';
select is(
  (select array[admin_vouchers_off::text, admin_pay_off::text, admin_offers_by::text, admin_offers_note]
     from public.place_settings where place_id = '00000000-0000-4000-8000-000000015557'),
  array['true', 'true', '00000000-0000-4000-8000-0000000f5557', 'Closing'],
  'the write stores the switches, who and the note');
select is(
  (select to_jsonb(s) - 'admin_vouchers_off' - 'admin_pay_off' - 'admin_offers_by' - 'admin_offers_at' - 'admin_offers_note'
     from public.place_settings s where place_id = '00000000-0000-4000-8000-000000015557'),
  (select owner from before_5557),
  'the owner''s switches are exactly as they were');

select throws_ok(
  $$update public.place_settings set admin_offers_note = repeat('n', 501)
     where place_id = '00000000-0000-4000-8000-000000015557'$$,
  '23514', null, 'a note over 500 characters is refused');

select ok(
  not has_column_privilege('anon', 'public.place_settings', 'admin_vouchers_off', 'SELECT')
  and not has_column_privilege('authenticated', 'public.place_settings', 'admin_vouchers_off', 'SELECT')
  and not has_column_privilege('anon', 'public.place_settings', 'admin_pay_off', 'SELECT')
  and not has_column_privilege('authenticated', 'public.place_settings', 'admin_pay_off', 'SELECT')
  and not has_column_privilege('authenticated', 'public.place_settings', 'admin_offers_note', 'SELECT'),
  'no client role reads the admin switches or the note');
select ok(
  not has_column_privilege('anon', 'public.place_settings', 'admin_vouchers_off', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.place_settings', 'admin_vouchers_off', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.place_settings', 'admin_pay_off', 'UPDATE'),
  'no client role writes the admin switches');

select * from finish();
rollback;
