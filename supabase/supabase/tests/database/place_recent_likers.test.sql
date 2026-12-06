-- MESITA-5226 — Home's likes preview: who place_recent_likers returns. Private
-- members, possible minors, quiet and deleted likers never come back; at most
-- three per place, by score (MESITA-5601: recency and capped followers, so
-- with no follower count known the newest first; a photo moves nobody up); the
-- total counts every shown liker; no consumer id and no last name leave; only
-- service_role may call it. The ranking itself: place_like_preview.test.sql.

begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000b5226'), ('00000000-0000-4000-8000-0000000c5226'),
  ('00000000-0000-4000-8000-0000000d5226'), ('00000000-0000-4000-8000-0000000e5226'),
  ('00000000-0000-4000-8000-0000000f5226');
insert into public.consumers (id, first_name, birth_year, avatar_url) values
  ('00000000-0000-4000-8000-0000000b5226', 'Ana', 1990, 'https://x/ana.jpg'),
  ('00000000-0000-4000-8000-0000000c5226', 'Beto', 1985, null),
  ('00000000-0000-4000-8000-0000000d5226', 'Cata', 1992, null),
  ('00000000-0000-4000-8000-0000000e5226', 'Dani', 1991, null),
  ('00000000-0000-4000-8000-0000000f5226', 'Eli', 1993, null);
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000005226', 'mesita-5226-probe', 'active', 'generating', 'MXN', 'Likers Probe');
update public.place_google set google_name = 'Likers Probe' where place_id = '00000000-0000-4000-8000-000000005226';

insert into public.place_activity (consumer_id, place_id, kind, created_at) values
  ('00000000-0000-4000-8000-0000000b5226', '00000000-0000-4000-8000-000000005226', 'saved', now() - interval '1 minute'),
  ('00000000-0000-4000-8000-0000000c5226', '00000000-0000-4000-8000-000000005226', 'saved', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000d5226', '00000000-0000-4000-8000-000000005226', 'saved', now() - interval '3 minutes'),
  ('00000000-0000-4000-8000-0000000e5226', '00000000-0000-4000-8000-000000005226', 'saved', now() - interval '4 minutes'),
  ('00000000-0000-4000-8000-0000000f5226', '00000000-0000-4000-8000-000000005226', 'viewed', now());

select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  3,
  'three faces at most by default; a view is not a like'
);
select is(
  (select array_agg(avatar_url order by created_at desc) from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  array['https://x/ana.jpg', null, null]::text[],
  'newest first when no follower count is known, the photo whatever the level'
);
-- MESITA-5601 retires MESITA-5344's photo-first: recency and capped followers
-- are the only inputs, so an older liker with a photo stays behind.
update public.consumers set avatar_url = 'https://x/dani.jpg' where id = '00000000-0000-4000-8000-0000000e5226';
update public.place_like_preview set refreshed_at = now() - interval '16 minutes'
 where place_id = '00000000-0000-4000-8000-000000005226';
select is(
  (select array_agg(avatar_url order by created_at desc) from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  array['https://x/ana.jpg', null, null]::text[],
  'a photo moves nobody up: the three are still the three newest'
);
update public.consumers set avatar_url = null where id = '00000000-0000-4000-8000-0000000e5226';

select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[], 50)),
  3,
  'the limit is capped at three, the stored faces, so fifty returns three of the four likers'
);
select is(
  (select max(total)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  4,
  'the total counts every shown liker'
);

-- MESITA-6190: blocks work both ways in the likes bar for a signed-in viewer.
-- Eli blocked Ana; Cata blocked Eli. Of the stored three (Ana, Beto, Cata)
-- only Beto stays for Eli; with no viewer the three stay.
insert into public.social_blocks (consumer_id, blocked_id) values
  ('00000000-0000-4000-8000-0000000f5226', '00000000-0000-4000-8000-0000000b5226'),
  ('00000000-0000-4000-8000-0000000d5226', '00000000-0000-4000-8000-0000000f5226');
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[], 3, '00000000-0000-4000-8000-0000000f5226')),
  1,
  'a viewer never sees a member they blocked, nor one who blocked them'
);
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  3,
  'with no viewer the likes bar is unchanged'
);
delete from public.social_blocks
 where consumer_id in ('00000000-0000-4000-8000-0000000f5226', '00000000-0000-4000-8000-0000000d5226');

update public.consumers set social_private = true where id = '00000000-0000-4000-8000-0000000b5226';
update public.consumers set birth_year = extract(year from now() at time zone 'utc')::int - 17
 where id = '00000000-0000-4000-8000-0000000c5226';
update public.place_activity set quiet = true where consumer_id = '00000000-0000-4000-8000-0000000d5226';
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  1,
  'private, possible minor and quiet likers never come back'
);

update public.consumers set deleted_at = now() where id = '00000000-0000-4000-8000-0000000e5226';
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000005226']::uuid[])),
  0,
  'a deleted liker never comes back'
);

select ok(
  (select not ('consumer_id' = any (proargnames)) and not ('last_name' = any (proargnames))
            and not ('instagram_followers_count' = any (proargnames))
     from pg_proc where proname = 'place_recent_likers'),
  'no consumer id, no last name and no follower count leave'
);
select ok(
  not has_function_privilege('anon', 'public.place_recent_likers(uuid[], integer, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.place_recent_likers(uuid[], integer, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.place_recent_likers(uuid[], integer, uuid)', 'execute'),
  'service_role only'
);

select * from finish();
rollback;
