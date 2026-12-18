-- MESITA-5601, MESITA-7428 — a place's likes preview: its three newest shown
-- likers, stored in place_like_preview, recomputed when a like is written and
-- when a stored row is older than 15 minutes, and never a member outside the
-- privacy gate. A follower count moves nobody.
-- Times are fixed: now() does not move inside this transaction.

begin;

create extension if not exists pgtap with schema public;

select plan(20);

-- The stored three of the probe place, as first names in order.
create function pg_temp.stored() returns text[] language sql as $$
  select coalesce(array_agg(c.first_name order by u.pos), '{}')
    from public.place_like_preview v
   cross join lateral unnest(v.consumer_ids) with ordinality as u (consumer_id, pos)
    join public.consumers c on c.id = u.consumer_id
   where v.place_id = '00000000-0000-4000-8000-000000015601';
$$;

-- What the reader answers for the probe place: initials in order.
create function pg_temp.answered() returns text[] language sql as $$
  select coalesce(array_agg(r.initials order by r.n), '{}')
    from (select t.initials, row_number() over () as n
            from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[]) t) r;
$$;

-- The stored row is 16 minutes old: past the reader's 15.
create function pg_temp.age_row() returns void language sql as $$
  update public.place_like_preview set refreshed_at = now() - interval '16 minutes'
   where place_id = '00000000-0000-4000-8000-000000015601';
$$;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5601'), ('00000000-0000-4000-8000-0000000b5601'),
  ('00000000-0000-4000-8000-0000000c5601'), ('00000000-0000-4000-8000-0000000d5601'),
  ('00000000-0000-4000-8000-0000000e5601'), ('00000000-0000-4000-8000-0000000f5601'),
  ('00000000-0000-4000-8000-000000105601');
insert into public.consumers (id, first_name, last_name, birth_year, avatar_url) values
  ('00000000-0000-4000-8000-0000000a5601', 'Ana', null, 1990, null),
  ('00000000-0000-4000-8000-0000000b5601', 'Beto', 'Ruiz', 1985, 'https://x/beto.jpg'),
  ('00000000-0000-4000-8000-0000000c5601', 'Cata', 'López', 1992, null),
  ('00000000-0000-4000-8000-0000000d5601', 'Dani', 'Mora', 1991, 'https://x/dani.jpg'),
  ('00000000-0000-4000-8000-0000000e5601', 'Eli', 'Paz', 1993, 'https://x/eli.jpg'),
  ('00000000-0000-4000-8000-0000000f5601', 'Fer', 'Sol', 1994, null),
  ('00000000-0000-4000-8000-000000105601', 'Zoe', 'Vega', 1990, 'https://x/zoe.jpg');
-- Follower counts, which must move nobody. Ana and Fer have none.
insert into public.consumer_instagram (consumer_id, instagram_followers_count, instagram_synced_at) values
  ('00000000-0000-4000-8000-0000000b5601', 5000, now()),
  ('00000000-0000-4000-8000-0000000c5601', 50000, now()),
  ('00000000-0000-4000-8000-0000000d5601', 9, now()),
  ('00000000-0000-4000-8000-0000000e5601', 0, now()),
  ('00000000-0000-4000-8000-000000105601', 10000000, now())
on conflict (consumer_id) do update
  set instagram_followers_count = excluded.instagram_followers_count,
      instagram_synced_at = excluded.instagram_synced_at;
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015601', 'mesita-5601-probe', 'active', 'generating', 'MXN', 'Preview Probe'),
  ('00000000-0000-4000-8000-000000025601', 'mesita-5601-empty', 'active', 'generating', 'MXN', 'Preview Empty');

select is(
  (select count(*)::int from public.place_like_preview where place_id = '00000000-0000-4000-8000-000000015601'),
  0, 'a place nobody liked has no stored row');
select is(pg_temp.answered(), '{}'::text[], 'and the reader answers nothing for it');

-- ━━━ The newest three, on fixed times ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Ana 1h, Cata 2h, Eli 10h, Beto 30h, Dani 100h. Fer only viewed.

insert into public.place_activity (consumer_id, place_id, kind, created_at) values
  ('00000000-0000-4000-8000-0000000a5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000b5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '30 hours'),
  ('00000000-0000-4000-8000-0000000c5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-0000000d5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '100 hours'),
  ('00000000-0000-4000-8000-0000000e5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '10 hours'),
  ('00000000-0000-4000-8000-0000000f5601', '00000000-0000-4000-8000-000000015601', 'viewed', now());

select is(pg_temp.stored(), array['Ana', 'Cata', 'Eli'],
  'the likes written, the place''s row holds the three newest, whatever the follower counts');
select ok(
  to_regprocedure('internal.place_like_ranking_params()') is null
    and not exists (select 1 from pg_proc where proname = 'place_like_rank'),
  'the score and its parameters are gone');

-- ━━━ What the reader answers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.answered(), array['A', 'CL', 'EP'],
  'the reader answers the stored three in order, initials on every face');
select results_eq(
  $$select first_name, avatar_url, total::int
      from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[])$$,
  $$values ('Ana'::text, null::text, 5), (null, null, 5), (null, 'https://x/eli.jpg', 5)$$,
  'the lead''s first name on the first row only, the photo or none, and the stored total');
select is(
  (select max(total)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[])),
  (select likes from public.place_like_counts where place_id = '00000000-0000-4000-8000-000000015601'),
  'the total is place_like_counts''s');
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[], 50)),
  3, 'never more than three, whatever limit is asked');
select is(
  (select count(*)::int from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[], 1)),
  1, 'fewer when fewer are asked for');

-- ━━━ A stale row is recomputed on read ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.place_like_preview set consumer_ids = '{}', liked_ats = '{}'
 where place_id = '00000000-0000-4000-8000-000000015601';
select is(pg_temp.answered(), '{}'::text[], 'a row computed less than 15 minutes ago is read as stored');
select pg_temp.age_row();
select is(pg_temp.answered(), array['A', 'CL', 'EP'], 'a row older than 15 minutes is recomputed on read');
select ok(
  (select refreshed_at = now() from public.place_like_preview where place_id = '00000000-0000-4000-8000-000000015601')
    and pg_temp.stored() = array['Ana', 'Cata', 'Eli'],
  'and the recomputed three are stored, stamped now');

-- ━━━ A like written updates the row at once ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Fer, now: the newest, so first.

insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000f5601', '00000000-0000-4000-8000-000000015601', 'saved');
select is(pg_temp.stored(), array['Fer', 'Ana', 'Cata'], 'a new like takes its seat with no wait for the 15 minutes');

delete from public.place_activity
 where consumer_id = '00000000-0000-4000-8000-0000000c5601' and place_id = '00000000-0000-4000-8000-000000015601'
   and kind = 'saved';
select is(pg_temp.stored(), array['Fer', 'Ana', 'Eli'], 'an unlike gives the seat up at once');

update public.place_activity set quiet = true
 where consumer_id = '00000000-0000-4000-8000-0000000f5601' and place_id = '00000000-0000-4000-8000-000000015601'
   and kind = 'saved';
select is(pg_temp.stored(), array['Ana', 'Eli', 'Beto'], 'so does a like turned quiet');

-- ━━━ The privacy gate ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Zoe: ten million followers, liked this second. Private.

update public.consumers set social_private = true where id = '00000000-0000-4000-8000-000000105601';
insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-000000105601', '00000000-0000-4000-8000-000000015601', 'saved');
select is(pg_temp.stored(), array['Ana', 'Eli', 'Beto'],
  'a private member is never stored, however new the like');

-- She goes public: no like is written, so the next refresh seats her.
update public.consumers set social_private = false where id = '00000000-0000-4000-8000-000000105601';
select pg_temp.age_row();
select is(pg_temp.answered(), array['ZV', 'A', 'EP'], 'public again, she leads from the next refresh');

-- She goes private again while the stored row still names her.
update public.consumers set social_private = true where id = '00000000-0000-4000-8000-000000105601';
select ok(
  '00000000-0000-4000-8000-000000105601' = any (
    (select consumer_ids from public.place_like_preview where place_id = '00000000-0000-4000-8000-000000015601')::uuid[]),
  'the stored row has not been recomputed yet');
select results_eq(
  $$select first_name, initials
      from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[])$$,
  $$values ('Ana'::text, 'A'::text), (null, 'EP')$$,
  'yet the reader never returns her: the gate is applied on every read, and the next member leads');

-- ━━━ Who may touch it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.place_like_preview', 'select')
    and not has_table_privilege('authenticated', 'public.place_like_preview', 'select')
    and has_table_privilege('service_role', 'public.place_like_preview', 'select')
    and (select relrowsecurity from pg_class where oid = 'public.place_like_preview'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_like_preview')
    and not has_function_privilege('anon', 'internal.place_like_preview_refresh_stale(uuid[])', 'execute')
    and not has_function_privilege('authenticated', 'internal.place_like_preview_refresh(uuid, boolean)', 'execute'),
  'the stored rows are Edge Functions only, and no client runs a refresh');

select * from finish();
rollback;
