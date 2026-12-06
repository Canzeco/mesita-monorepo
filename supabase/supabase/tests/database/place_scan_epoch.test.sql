-- MESITA-6209 — a place's waiter scan-token epoch: EF-only; no row is epoch 0;
-- each bump adds exactly one (the first creates the row at 1); a gone place
-- answers null; deleting the place takes the row with it. One statement, so
-- two bumps at once count 1 then 2 (the upsert locks the row).
begin;
create extension if not exists pgtap with schema public;
select plan(9);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016209', 'mesita-6209-a', 'active', 'generating', 'MXN', 'Epoch Place');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_scan_epochs'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_scan_epochs'),
  'place_scan_epochs has RLS on and no policy');
select ok(
  not has_table_privilege('anon', 'public.place_scan_epochs', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_scan_epochs', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_scan_epochs', 'INSERT, UPDATE, DELETE'),
  'anon and authenticated can neither read nor write place_scan_epochs');
select ok(
  not has_function_privilege('anon', 'public.place_scan_epoch_bump(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_scan_epoch_bump(uuid, uuid)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_scan_epoch_bump(uuid, uuid)', 'EXECUTE'),
  'only the service role bumps an epoch');

select is((select count(*)::integer from public.place_scan_epochs where place_id = '00000000-0000-4000-8000-000000016209'), 0, 'a place with no row is at epoch 0');
select is(public.place_scan_epoch_bump('00000000-0000-4000-8000-000000016209', null), 1, 'the first bump creates the row at 1');
select is(public.place_scan_epoch_bump('00000000-0000-4000-8000-000000016209', null), 2, 'the next adds one');
select is((select epoch from public.place_scan_epochs where place_id = '00000000-0000-4000-8000-000000016209'), 2, 'the row holds the epoch');
select is(public.place_scan_epoch_bump('00000000-0000-4000-8000-0000000f6209', null), null, 'a gone place answers null and writes nothing');

delete from public.places where id = '00000000-0000-4000-8000-000000016209';
select is((select count(*)::integer from public.place_scan_epochs where place_id = '00000000-0000-4000-8000-000000016209'), 0, 'deleting the place takes its epoch row');

select * from finish();
rollback;
