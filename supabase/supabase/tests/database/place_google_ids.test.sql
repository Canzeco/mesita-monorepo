-- MESITA-7107: a place keeps its identity when Google changes its Place ID.
-- What would lose data: an old ID forgotten, an ID moved to another place, a
-- change made on old facts, or two places merged.
begin;

create extension if not exists pgtap with schema public;

select plan(20);

insert into public.places (id, slug, name, status, content_status) values
  ('00000000-0000-4000-8000-000000007101', 'gid-one', 'One', 'active', 'ready'),
  ('00000000-0000-4000-8000-000000007102', 'gid-two', 'Two', 'active', 'ready');
update public.place_google set google_place_id = 'gid_one_a' where place_id = '00000000-0000-4000-8000-000000007101';
update public.place_google set google_place_id = 'gid_two_a' where place_id = '00000000-0000-4000-8000-000000007102';

select is(
  (select count(*)::int from public.place_google_ids
    where place_id in ('00000000-0000-4000-8000-000000007101', '00000000-0000-4000-8000-000000007102') and retired_at is null),
  2, 'each place has its current ID in the history');

select is(
  place_google_id_change('00000000-0000-4000-8000-000000007101', 'gid_one_a', 'gid_one_b', 'google') ->> 'outcome',
  'changed', 'the ID changes');
select is(
  (select google_place_id from public.place_google where place_id = '00000000-0000-4000-8000-000000007101'),
  'gid_one_b', 'the place has the new ID');
select ok(
  (select retired_at is not null and place_id = '00000000-0000-4000-8000-000000007101'
     from public.place_google_ids where google_place_id = 'gid_one_a'),
  'the old ID still names the same place');
select is(
  (select source from public.place_google_ids where google_place_id = 'gid_one_b'), 'google', 'who brought the new ID is kept');

select is(
  place_google_id_change('00000000-0000-4000-8000-000000007101', 'gid_one_a', 'gid_one_c', 'search') ->> 'outcome',
  'stale', 'a caller that read the old ID changes nothing');

select is(
  place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_two_a', 'gid_one_b', 'google') ->> 'outcome',
  'taken', 'another place''s current ID is refused');
select is(
  place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_two_a', 'gid_one_a', 'staff') ->> 'outcome',
  'taken', 'another place''s old ID is refused too');
select is(
  (select google_place_id from public.place_google where place_id = '00000000-0000-4000-8000-000000007102'),
  'gid_two_a', 'the refused place keeps its ID');
select is(
  (select problem from public.place_google_checks where place_id = '00000000-0000-4000-8000-000000007102'),
  'taken', 'and waits for staff');

select throws_ok(
  $$update public.place_google set google_place_id = 'gid_one_a' where place_id = '00000000-0000-4000-8000-000000007102'$$,
  '23505', null, 'no writer can take another place''s old ID around the door');

select is(
  place_google_id_change('00000000-0000-4000-8000-000000007101', 'gid_one_b', 'gid_one_a', 'google') ->> 'outcome',
  'changed', 'a place may go back to an ID it had');

select ok(
  not place_google_check_write('00000000-0000-4000-8000-000000007101', 'gid_one_b', 'gone', null)
  and (select problem is null from public.place_google_checks where place_id = '00000000-0000-4000-8000-000000007101'),
  'a late check never marks the ID that replaced the one it asked about');

select ok(
  not place_google_id_release('00000000-0000-4000-8000-000000007101', 'gid_one_a'),
  'the current ID cannot be forgotten');
select ok(
  place_google_id_release('00000000-0000-4000-8000-000000007101', 'gid_one_b')
  and place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_two_a', 'gid_one_b', 'staff') ->> 'outcome' = 'changed',
  'a forgotten ID can be given to the place it belongs to');

update public.places set content_status = 'generating' where id = '00000000-0000-4000-8000-000000007102';
select is(
  place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_one_b', 'gid_two_c', 'staff') ->> 'outcome',
  'enriching', 'no change while a Rebuild runs');
update public.places set content_status = 'ready' where id = '00000000-0000-4000-8000-000000007102';

update public.places set status = 'paused' where id = '00000000-0000-4000-8000-000000007101';
select is(
  place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_one_b', 'gid_one_a', 'google') ->> 'outcome',
  'taken', 'nothing automatic takes a disabled place''s ID');
select is(
  place_google_id_change('00000000-0000-4000-8000-000000007102', 'gid_one_b', 'gid_one_a', 'staff') ->> 'outcome',
  'changed', 'staff take a disabled duplicate''s ID');
select is(
  (select google_place_id from public.place_google where place_id = '00000000-0000-4000-8000-000000007101'),
  null, 'and the duplicate is left with none');

select ok(
  not has_function_privilege('authenticated', 'public.place_google_id_change(uuid, text, text, text)', 'execute')
  and not has_table_privilege('anon', 'public.place_google_ids', 'select')
  and not has_table_privilege('authenticated', 'public.place_google_checks', 'select'),
  'clients can neither change nor read them');

select * from finish();
rollback;
