-- MESITA-8192 — closing an account deletes that guest's Rewards rows, the
-- phones holding a pass included, and nobody else's.
begin;
create extension if not exists pgtap with schema public;
select plan(5);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018192', 'mesita-8192-a', 'active', 'generating', 'MXN', 'Close Place');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a8192'), ('00000000-0000-4000-8000-0000000b8192');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a8192', 'Ana'), ('00000000-0000-4000-8000-0000000b8192', 'Beto');
insert into public.reward_memberships (id, place_id, consumer_id, visits_to_fill) values
  ('00000000-0000-4000-8000-0000000c8192', '00000000-0000-4000-8000-000000018192', '00000000-0000-4000-8000-0000000a8192', 7),
  ('00000000-0000-4000-8000-0000000d8192', '00000000-0000-4000-8000-000000018192', '00000000-0000-4000-8000-0000000b8192', 7);
insert into public.place_visits (place_id, consumer_id, local_day) values
  ('00000000-0000-4000-8000-000000018192', '00000000-0000-4000-8000-0000000a8192', '2026-12-30'),
  ('00000000-0000-4000-8000-000000018192', '00000000-0000-4000-8000-0000000b8192', '2026-12-30');
select public.reward_pass_device_register('device-a8192', '00000000-0000-4000-8000-0000000c8192', 'aaaaaaaaaaaaaaaa');

update public.consumers set first_name = 'Anna' where id = '00000000-0000-4000-8000-0000000a8192';
select is((select count(*)::integer from public.reward_pass_devices where membership_id = '00000000-0000-4000-8000-0000000c8192'), 1, 'editing a profile deletes nothing');

update public.consumers set deleted_at = now() where id = '00000000-0000-4000-8000-0000000a8192';
select is((select count(*)::integer from public.reward_memberships where consumer_id = '00000000-0000-4000-8000-0000000a8192'), 0, 'closing deletes the card');
select is((select count(*)::integer from public.reward_pass_devices where membership_id = '00000000-0000-4000-8000-0000000c8192'), 0, 'and the phone holding its pass');
select is((select count(*)::integer from public.place_visits where consumer_id = '00000000-0000-4000-8000-0000000a8192'), 0, 'and the visits');
select is(
  (select count(*)::integer from public.reward_memberships where consumer_id = '00000000-0000-4000-8000-0000000b8192')
  + (select count(*)::integer from public.place_visits where consumer_id = '00000000-0000-4000-8000-0000000b8192'),
  2, 'another guest keeps theirs');

select * from finish();
rollback;
