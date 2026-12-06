-- MESITA-6202 — a private guest's photo stays hidden from places.
-- place_guest_face is what every business reader (Monitor, tickets,
-- customers) puts on a row: the guest's photo and Instagram mark. It shows
-- them only when place_like_shown(c) is true (not deleted, not private), the
-- same guard place_recent_likers uses; a private or closed guest answers a
-- face with no photo and no mark, and a guest who is not there answers null.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6202'), ('00000000-0000-4000-8000-0000000b6202'),
  ('00000000-0000-4000-8000-0000000c6202');
insert into public.consumers (id, first_name, birth_year, avatar_url, social_private, deleted_at) values
  ('00000000-0000-4000-8000-0000000a6202', 'Ana', 1990, 'https://img.test/ana.jpg', false, null),
  ('00000000-0000-4000-8000-0000000b6202', 'Beto', 1985, 'https://img.test/beto.jpg', true, null),
  ('00000000-0000-4000-8000-0000000c6202', 'Cata', 1992, 'https://img.test/cata.jpg', false, now());

insert into public.consumer_instagram (consumer_id, instagram_handle, instagram_handle_shown, instagram_verified_at) values
  ('00000000-0000-4000-8000-0000000a6202', 'ana.6202', true, now()),
  ('00000000-0000-4000-8000-0000000b6202', 'beto.6202', true, now());

select is(public.place_guest_face('00000000-0000-4000-8000-0000000a6202') ->> 'avatar_url', 'https://img.test/ana.jpg',
  'a public guest shows their photo');

select is(public.place_guest_face('00000000-0000-4000-8000-0000000b6202') ->> 'avatar_url', null,
  'a private guest shows no photo');
select is((public.place_guest_face('00000000-0000-4000-8000-0000000b6202') ->> 'instagram')::boolean, false,
  'a private guest shows no Instagram mark, though their handle is verified');
select is((select instagram_handle is not null and instagram_verified_at is not null
             from public.consumer_instagram where consumer_id = '00000000-0000-4000-8000-0000000b6202'), true,
  'the private guest does have a verified handle: the mark was hidden, not absent');

select is(public.place_guest_face('00000000-0000-4000-8000-0000000c6202') ->> 'avatar_url', null,
  'a closed account shows no photo');

select is((public.place_guest_face('00000000-0000-4000-8000-0000000a6202') ->> 'instagram')::boolean, true,
  'a public guest with a verified handle shows the Instagram mark');

select is(public.place_guest_face('00000000-0000-4000-8000-0000000d6202'), null,
  'a guest who is not there answers null');

select * from finish();
rollback;
