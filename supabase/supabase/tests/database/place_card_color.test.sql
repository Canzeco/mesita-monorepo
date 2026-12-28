-- MESITA-8097 (unwanted writes): a build never changes a claimed place's card
-- colour, and a colour outside the list is refused.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018097', 'mesita-8097-color', 'active', 'generating', 'MXN', 'Color Probe');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000028097', 'owner-8097@example.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-000000028097') on conflict (id) do nothing;

create function pg_temp.color() returns text language sql as $$
  select card_color from public.place_settings where place_id = '00000000-0000-4000-8000-000000018097';
$$;

select is(public.place_card_color_pick('00000000-0000-4000-8000-000000018097', 'green'), true, 'the build colours a place nobody owns');
select is(pg_temp.color(), 'green', 'the colour is kept');
select throws_ok($$ select public.place_card_color_pick('00000000-0000-4000-8000-000000018097', '#ff0000') $$, '23514', null, 'a colour outside the list is refused');

insert into public.place_members (place_id, consumer_id, role, method) values
  ('00000000-0000-4000-8000-000000018097', '00000000-0000-4000-8000-000000028097', 'owner', 'review');

select is(public.place_card_color_pick('00000000-0000-4000-8000-000000018097', 'blue'), false, 'a claimed place refuses the build''s colour');
select is(pg_temp.color(), 'green', 'and keeps its own');
select is(has_function_privilege('authenticated', 'public.place_card_color_pick(uuid, text)', 'execute'), false, 'no guest can call it');

select * from finish();
rollback;
