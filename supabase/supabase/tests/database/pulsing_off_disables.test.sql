-- MESITA-4233 — Pulsing off hides the place: Google's CLOSED_* business
-- status turns an active place paused (Disabled), whichever writer sets it;
-- OPERATIONAL again does not re-enable; archived stays archived.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014233', 'mesita-4233-pulsing', 'active', 'ready', 'MXN', 'Pulsing Probe'),
  ('00000000-0000-4000-8000-000000024233', 'mesita-4233-closed-first', 'active', 'ready', 'MXN', 'Closed First Probe'),
  ('00000000-0000-4000-8000-000000034233', 'mesita-4233-archived', 'archived', 'ready', 'MXN', 'Archived Probe');
update public.places set business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000014233';
update public.place_google set google_name = 'Pulsing Probe' where place_id = '00000000-0000-4000-8000-000000014233';
update public.places set business_status = 'CLOSED_PERMANENTLY' where id = '00000000-0000-4000-8000-000000024233';
update public.place_google set google_name = 'Closed First Probe' where place_id = '00000000-0000-4000-8000-000000024233';
update public.places set business_status = 'OPERATIONAL' where id = '00000000-0000-4000-8000-000000034233';
update public.place_google set google_name = 'Archived Probe' where place_id = '00000000-0000-4000-8000-000000034233';

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000014233'),
  'active', 'an OPERATIONAL place stays active');

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000024233'),
  'paused', 'a place whose profile already says closed starts Disabled');

update public.places set business_status = 'CLOSED_TEMPORARILY'
 where id = '00000000-0000-4000-8000-000000014233';

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000014233'),
  'paused', 'Google CLOSED_TEMPORARILY disables the place');

update public.places set business_status = 'OPERATIONAL'
 where id = '00000000-0000-4000-8000-000000014233';

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000014233'),
  'paused', 'OPERATIONAL again does not re-enable it (one way)');

update public.places set status = 'active' where id = '00000000-0000-4000-8000-000000014233';
update public.place_google set google_name = 'Pulsing Probe Renamed'
 where place_id = '00000000-0000-4000-8000-000000014233';

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000014233'),
  'active', 'an operator Enable holds while Google stays OPERATIONAL');

update public.places set business_status = 'CLOSED_PERMANENTLY'
 where id = '00000000-0000-4000-8000-000000034233';

select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000034233'),
  'archived', 'an archived place stays archived');

select * from finish();

rollback;
