-- MESITA-7148: reports. Only the service role reads them or turns a place's
-- guest key into a guest; the list answers open reports and their counts; a
-- resolved report leaves the open list and can be sent again.
begin;

create extension if not exists pgtap with schema public;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a7148', null), ('00000000-0000-4000-8000-0000000b7148', null),
  ('00000000-0000-4000-8000-0000000f7148', 'staff-7148@example.com');
-- Beto is Public: only a Public member's like makes a guest (MESITA-8185).
insert into public.consumers (id, first_name, birth_year) values
  ('00000000-0000-4000-8000-0000000a7148', 'Ana', 1990), ('00000000-0000-4000-8000-0000000b7148', 'Beto', 1990);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017148', 'mesita-7148-p', 'active', 'ready', 'MXN', 'Report Probe');
insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000b7148', '00000000-0000-4000-8000-000000017148', 'saved');

select ok((select relrowsecurity from pg_class where oid = 'public.reports'::regclass)
      and not has_table_privilege('anon', 'public.reports', 'select')
      and not has_table_privilege('authenticated', 'public.reports', 'insert'), 'reports is EF-only');
select ok(not has_function_privilege('authenticated', 'public.admin_reports(text, text, jsonb, integer)', 'execute')
      and not has_function_privilege('anon', 'public.place_customer_id(uuid, text)', 'execute'), 'the readers are service role only');

select is(public.place_customer_id('00000000-0000-4000-8000-000000017148',
            public.place_customer_key('00000000-0000-4000-8000-000000017148', '00000000-0000-4000-8000-0000000b7148')),
          '00000000-0000-4000-8000-0000000b7148'::uuid, 'a place names its own guest by key');
select is(public.place_customer_id('00000000-0000-4000-8000-000000017148',
            public.place_customer_key('00000000-0000-4000-8000-000000017148', '00000000-0000-4000-8000-0000000a7148')),
          null, 'someone who is not its guest has no key there');

insert into public.reports (id, category, sender, consumer_id, member_id, place_id, reported_id, reason, note, created_at) values
  ('00000000-0000-4000-8000-000000a17148', 'credits_not_accepted', 'guest', '00000000-0000-4000-8000-0000000a7148', null, '00000000-0000-4000-8000-000000017148', null, null, null, now() - interval '3 hours'),
  ('00000000-0000-4000-8000-000000b17148', 'guest_reported_by_business', 'business', null, '00000000-0000-4000-8000-0000000f7148', '00000000-0000-4000-8000-000000017148', '00000000-0000-4000-8000-0000000b7148', null, 'Left without paying', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-000000c17148', 'person_reported', 'guest', '00000000-0000-4000-8000-0000000a7148', null, null, '00000000-0000-4000-8000-0000000b7148', 'spam', null, now() - interval '1 hour');

select throws_ok($$insert into public.reports (category, sender, consumer_id) values
  ('feedback', 'guest', '00000000-0000-4000-8000-0000000a7148')$$, '23514', null, 'feedback needs its words');
select throws_ok($$insert into public.reports (category, sender, consumer_id, place_id) values
  ('place_problem', 'guest', '00000000-0000-4000-8000-0000000a7148', '00000000-0000-4000-8000-000000017148')$$, '23514', null, 'a place problem says what is wrong');
select lives_ok($$insert into public.reports (category, sender, consumer_id, place_id, reason, created_at) values
  ('place_problem', 'guest', '00000000-0000-4000-8000-0000000a7148', '00000000-0000-4000-8000-000000017148', 'wrong_info', now() - interval '4 hours')$$, 'and needs no note');
select throws_ok($$insert into public.reports (category, sender, consumer_id, reported_id, reason) values
  ('person_reported', 'guest', '00000000-0000-4000-8000-0000000a7148', '00000000-0000-4000-8000-0000000b7148', 'spam')$$, '23505', null, 'one open report per person and reason');

select is((public.admin_reports() -> 'counts' ->> 'guest_reported_by_business')::int, 1, 'open reports are counted by category');
select is((select x ->> 'member_email' from jsonb_array_elements(public.admin_reports('guest_reported_by_business') -> 'reports') x),
          'staff-7148@example.com', 'a place''s report says who sent it');
select is((select x -> 'reported' ->> 'name' from jsonb_array_elements(public.admin_reports('guest_reported_by_business') -> 'reports') x),
          'Beto', 'and who it is about');
select is(public.admin_reports(null, 'open', null, 1) -> 'next' ->> 'id', '00000000-0000-4000-8000-000000c17148', 'a full page names the next');
select is(public.admin_reports(null, 'open', public.admin_reports(null, 'open', null, 1) -> 'next', 1) -> 'reports' -> 0 ->> 'id',
          '00000000-0000-4000-8000-000000b17148', 'the next page starts after it');

update public.reports set resolved_at = now(), resolved_by = '00000000-0000-4000-8000-0000000f7148', resolution_note = 'Warned'
 where id = '00000000-0000-4000-8000-000000c17148';
select is((select count(*)::int from jsonb_array_elements(public.admin_reports('person_reported', 'resolved') -> 'reports')), 1, 'a resolved report moves to Resolved');
select is((select count(*)::int from jsonb_array_elements(public.admin_reports() -> 'reports')), 4, 'with no status the list holds every report, answered or not');
select lives_ok($$insert into public.reports (category, sender, consumer_id, reported_id, reason) values
  ('person_reported', 'guest', '00000000-0000-4000-8000-0000000a7148', '00000000-0000-4000-8000-0000000b7148', 'spam')$$, 'and can be sent again');

delete from auth.users where id = '00000000-0000-4000-8000-0000000f7148';
select is((select member_id from public.reports where id = '00000000-0000-4000-8000-000000b17148'), null, 'the place''s report outlives its sender');

select * from finish();
rollback;
