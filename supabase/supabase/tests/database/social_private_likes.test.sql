-- MESITA-8173 — a Private member's like is "A private user" in Social: a row
-- that carries no identity and no hour, only since the day this shipped, and
-- only while the member is Private. Minors, members with no birth year, the
-- test guest and deleted accounts stay out, and a private view never shows. A
-- private like waits for its UTC day to be over, and the likes total never counts it.
--
-- social_feed_page and social_place_page write consumer_social_level's rule as
-- a join, for speed. The parity test below is what keeps the two one rule.

begin;

create extension if not exists pgtap with schema public;

select plan(22);

-- Read before anything here moves it: the migration wrote the moment.
select ok(
  (select social_private_likes_since <= now() from public.app_config where id = 1),
  'the migration recorded since when private likes show'
);
update public.app_config set social_private_likes_since = '2026-12-10 00:00:00+00' where id = 1;

create function pg_temp.member(n integer) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-0000817300' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.place(n integer) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-0000817310' || lpad(n::text, 2, '0'))::uuid $$;

-- 1 Public · 2 Public with Instagram · 3 Private, everything filled in ·
-- 4 under 18 (18 by the year) · 5 no birth year · 6 test guest · 7 deleted ·
-- 8 Private and under 18 · 9 Private with no birth year · 10 Private test guest ·
-- 11 Private and deleted · 12 just 18 for sure (19 by the year), Private.
insert into auth.users (id) select pg_temp.member(n) from generate_series(1, 12) n;
insert into public.consumers (id, first_name, avatar_url, sex, birth_year, social_private, is_test_guest, deleted_at)
select pg_temp.member(n), 'Name' || n, 'https://example.test/' || n || '.jpg', 'female',
       case when n in (5, 9) then null
            when n in (4, 8) then extract(year from now() at time zone 'utc')::int - 18
            when n = 12 then extract(year from now() at time zone 'utc')::int - 19
            else 1990 end,
       n in (3, 8, 9, 10, 11, 12),
       n in (6, 10),
       case when n in (7, 11) then now() end
  from generate_series(1, 12) n;
insert into public.consumer_instagram (consumer_id, instagram_handle, instagram_verified_at, instagram_handle_shown)
select pg_temp.member(n), 'handle.8173.' || n, now(), true from unnest(array[2, 3]) n;
insert into public.places (id, slug, status, content_status, currency, name)
select pg_temp.place(n), 'mesita-8173-probe-' || n, 'active', 'generating', 'MXN', 'Private Probe ' || n
  from generate_series(1, 2) n;

-- Everybody likes place 1 on 20 December, one a minute, and opens it an hour later.
insert into public.place_activity (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(1), 'saved', '2026-12-20 15:00:00+00'::timestamptz + n * interval '1 minute'
  from generate_series(1, 12) n;
insert into public.place_events (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(1), 'viewed', '2026-12-20 16:00:00+00'::timestamptz + n * interval '1 minute'
  from generate_series(1, 12) n;

-- Both reads, this test's places only, with their name.
create temp view both_reads as
  select 'feed' as read, f.* from public.social_feed_page(500) f where f.place_id in (pg_temp.place(1), pg_temp.place(2))
  union all
  select 'place', p.* from generate_series(1, 2) n, public.social_place_page(pg_temp.place(n), 500) p;

-- ── Who appears ──────────────────────────────────────────────────────────────

select results_eq(
  $$select read, count(*)::int from pg_temp.both_reads
     where cursor_id in (select pg_temp.member(n) from generate_series(4, 11) n) group by read$$,
  $$select null::text, null::int where false$$,
  'under 18, no birth year, the test guest and a deleted account never appear, named or as "A private user"'
);
select results_eq(
  $$select read, cursor_id, private, kind from pg_temp.both_reads order by 1, 2, 4$$,
  $$select r, pg_temp.member(n), n in (3, 12), k
      from unnest(array['feed', 'place']) r, unnest(array[1, 2, 3, 12]) n, unnest(array['saved', 'viewed']) k
     where not (n in (3, 12) and k = 'viewed') order by 1, 2, 4$$,
  'Public members show their likes and views, Private adults only their likes'
);
select is(
  (select count(*)::int from pg_temp.both_reads where private and kind <> 'saved'), 0,
  'a private view never appears'
);

-- The join is consumer_social_level's rule, whatever the member.
select results_eq(
  $$select cursor_id, private from public.social_place_page(pg_temp.place(1), 500) where kind = 'saved' order by 1$$,
  $$select c.id, public.consumer_social_level(c) = 'private'
      from public.consumers c
      join public.place_activity a on a.consumer_id = c.id and a.place_id = pg_temp.place(1)
     where c.deleted_at is null
       and (public.consumer_social_level(c) <> 'private'
            or public.consumer_social_level(jsonb_populate_record(c, '{"social_private": false}')) <> 'private')
     order by 1$$,
  'the reads agree with consumer_social_level: private is someone who would be Public but for their choice'
);

-- ── What a private row carries ───────────────────────────────────────────────

select is(
  (select count(*)::int from pg_temp.both_reads
    where private
      and (consumer_id is not null or first_name is not null or avatar_url is not null or instagram_handle is not null
           or instagram_followers_count is not null or plan is not null or birth_year is not null or sex is not null
           or instagram or not anonymous)), 0,
  'a private row carries no identity, though its member has a photo, an age and a shared Instagram'
);
select is(
  (select count(distinct to_jsonb(b) - 'cursor_id' - 'cursor_at' - 'read')::int from pg_temp.both_reads b where private), 1,
  'but for the sealed cursor, two private likes of one place and day are the same row'
);
select is(
  (select array_agg(distinct created_at) from pg_temp.both_reads where private),
  array['2026-12-20 00:00:00+00'::timestamptz],
  'the time of a private like is its UTC day'
);
select ok(
  (select bool_and(first_name = 'Name2' and instagram_handle = 'handle.8173.2' and avatar_url is not null and birth_year = 1990)
     from pg_temp.both_reads where cursor_id = pg_temp.member(2))
    and (select bool_and(first_name = 'Name1' and avatar_url is null and instagram_handle is null
                         and created_at = cursor_at and consumer_id = cursor_id)
           from pg_temp.both_reads where cursor_id = pg_temp.member(1)),
  'a Public row is as it was: the name and the exact time, a photo and handle only with a shared Instagram'
);
select results_eq(
  $$select read, array_agg(private) from (
      select 'feed' as read, private from public.social_feed_page(500) where place_id = pg_temp.place(1)
      union all select 'place', private from public.social_place_page(pg_temp.place(1), 500)) x group by read order by read$$,
  $$select r, array[false, false, false, false, true, true] from unnest(array['feed', 'place']) r order by r$$,
  'in both reads private likes sit after their day''s public events, so their place tells no hour'
);

-- ── As the profile is now ────────────────────────────────────────────────────

update public.consumers set social_private = false where id = pg_temp.member(3);
select ok(
  (select count(*) = 4 and bool_and(not private and first_name = 'Name3' and consumer_id = pg_temp.member(3)
                                    and instagram_handle = 'handle.8173.3' and created_at = cursor_at)
     from pg_temp.both_reads where cursor_id = pg_temp.member(3)),
  'Private to Public: the like shows its member at once, and so does the view'
);
update public.consumers set social_private = true where id = pg_temp.member(1);
select ok(
  (select count(*) = 2 and bool_and(private and kind = 'saved' and first_name is null and consumer_id is null)
     from pg_temp.both_reads where cursor_id = pg_temp.member(1)),
  'Public to Private: the name leaves the past like at once, and the view goes'
);
select ok(
  (select not public.place_like_shown(c) from public.consumers c where id = pg_temp.member(1))
    and not exists (select 1 from public.place_activity_history_by(pg_temp.place(1), 'saved', '2026-12-20 15:01:00+00'))
    and not exists (select 1 from public.place_activity_history_by(pg_temp.place(1), 'saved', '2026-12-20 00:00:00+00')),
  'a private like opens no person card, and is in neither the likes total nor the preview'
);

-- ── Since when ───────────────────────────────────────────────────────────────

insert into public.place_activity (consumer_id, place_id, kind, created_at, quiet) values
  (pg_temp.member(12), pg_temp.place(2), 'saved', '2026-12-09 23:59:59.999999+00', false),
  (pg_temp.member(1),  pg_temp.place(2), 'saved', '2026-12-10 00:00:00+00', false),
  (pg_temp.member(3),  pg_temp.place(2), 'saved', '2026-12-09 12:00:00+00', false),
  (pg_temp.member(2),  pg_temp.place(2), 'saved', '2026-12-11 12:00:00+00', true);
select results_eq(
  $$select read, cursor_id, private from pg_temp.both_reads where place_id = pg_temp.place(2) order by 1, 2$$,
  $$select r, pg_temp.member(n), n = 1 from unnest(array['feed', 'place']) r, unnest(array[1, 3]) n order by 1, 2$$,
  'a private like from before the moment never appears; a Public member''s does; a quiet like never'
);
update public.app_config set social_private_likes_since = null where id = 1;
select is((select count(*)::int from pg_temp.both_reads where private), 0, 'with no moment recorded, no private like shows');
update public.app_config set social_private_likes_since = '2026-12-10 00:00:00+00' where id = 1;

-- ── Paging: one row at a time gives every row, in order, once ────────────────

-- Ties on purpose: one instant shared by a view and likes, one at midnight.
update public.place_activity set created_at = '2026-12-20 00:00:00+00'
 where place_id = pg_temp.place(1) and consumer_id in (pg_temp.member(2), pg_temp.member(12));
update public.place_events set created_at = '2026-12-20 16:00:00+00' where place_id = pg_temp.place(1);

create function pg_temp.walk_place() returns setof text language plpgsql as $$
declare r record; at timestamptz; id uuid; k text; p boolean := false;
begin
  loop
    select * into r from public.social_place_page(pg_temp.place(1), 1, at, id, k, p);
    exit when not found;
    return next r.cursor_id || r.kind || r.private;
    at := r.cursor_at; id := r.cursor_id; k := r.kind; p := r.private;
  end loop;
end $$;
create function pg_temp.walk_feed() returns setof text language plpgsql as $$
declare r record; at timestamptz; id uuid; pl uuid; k text; p boolean := false;
begin
  loop
    select * into r from public.social_feed_page(1, at, id, pl, k, p);
    exit when not found or r.cursor_at < '2026-12-20 00:00:00+00';
    if r.place_id = pg_temp.place(1) then return next r.cursor_id || r.kind || r.private; end if;
    at := r.cursor_at; id := r.cursor_id; pl := r.place_id; k := r.kind; p := r.private;
  end loop;
end $$;
select results_eq(
  'select * from pg_temp.walk_place()',
  'select cursor_id || kind || private from public.social_place_page(pg_temp.place(1), 500)',
  'a place''s tab, one row a page: nothing skipped, repeated or moved'
);
select results_eq(
  'select * from pg_temp.walk_feed()',
  'select cursor_id || kind || private from public.social_feed_page(500) where place_id = pg_temp.place(1)',
  'the feed, one row a page: nothing skipped, repeated or moved'
);
select is((select count(*)::int from pg_temp.walk_place()), 6, 'and the walk is not empty');

-- ── Not before its day is over, and the total ────────────────────────────────

delete from public.place_activity where place_id = pg_temp.place(2);
-- Everybody likes place 2 now; member 12, Private, also did in yesterday's last instant.
insert into public.place_activity (consumer_id, place_id, kind, created_at)
select pg_temp.member(n), pg_temp.place(2), 'saved',
       case when n = 12 then date_trunc('day', now(), 'UTC') - interval '1 microsecond' else now() end
  from generate_series(1, 12) n;
select results_eq(
  $$select read, cursor_id, private from pg_temp.both_reads where place_id = pg_temp.place(2) order by 1, 2$$,
  $$select r, pg_temp.member(n), n = 12 from unnest(array['feed', 'place']) r, unnest(array[2, 3, 12]) n order by 1, 2$$,
  'a private like shows once its UTC day is over, a Public member''s at once'
);
select is((select likes from public.place_like_counts where place_id = pg_temp.place(2)), 2,
  'a place''s likes total is Public members only: a private like, a minor''s or any other hidden one never moves it');

-- ── Who may call ─────────────────────────────────────────────────────────────

select ok(
  not exists (select 1 from unnest(array['anon', 'authenticated']) r,
                            unnest(array['public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean)',
                                         'public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean)']) f
               where has_function_privilege(r, f, 'execute')),
  'client roles cannot run the reads (they name members and hold the real rows)'
);
select ok(
  has_function_privilege('service_role', 'public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean)', 'execute'),
  'the Edge Functions can'
);

select * from finish();
rollback;
