-- MESITA-5601 — a place's likes preview: the top three likers are ranked by
-- 0.5^(age_hours / H) × log10(1 + min(followers, F_max)), stored in
-- place_like_preview, recomputed when a like is written and when a stored row
-- is older than 15 minutes, and never show a member outside the privacy gate.
-- Times are fixed: now() does not move inside this transaction.

begin;

create extension if not exists pgtap with schema public;

select plan(27);

-- The three parameters, set like the admin console's Social box does.
create function pg_temp.params(p_half_life integer, p_cap integer, p_unknown integer) returns void
language sql as $$
  update public.app_config c
     set discovery_config = jsonb_set(coalesce(c.discovery_config, '{}'::jsonb), '{social}',
           coalesce(c.discovery_config -> 'social', '{}'::jsonb)
             || jsonb_build_object('halfLifeHours', p_half_life, 'followerCap', p_cap, 'unknownFollowers', p_unknown))
   where c.id = 1;
$$;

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

select pg_temp.params(48, 10000, 100);
select results_eq(
  'select half_life_hours, follower_cap, unknown_followers from internal.place_like_ranking_params()',
  $$values (48::double precision, 10000::double precision, 100::double precision)$$,
  'the ranking reads its three parameters from discovery_config.social');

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
-- Follower counts, each with when it was read. Ana and Fer have none: unknown.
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

-- ━━━ The formula, on fixed times ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- H = 48, F_max = 10,000, unknown = 100:
--   Cata   2h, 50,000 (capped)  0.5^(2/48)   × log10(10001) = 3.886
--   Beto  30h,  5,000           0.5^(30/48)  × log10(5001)  = 2.399
--   Ana    1h, unknown (100)    0.5^(1/48)   × log10(101)   = 1.976
--   Dani 100h,      9           0.5^(100/48) × log10(10)    = 0.236
--   Eli   10h,      0           anything     × log10(1)     = 0

insert into public.place_activity (consumer_id, place_id, kind, created_at) values
  ('00000000-0000-4000-8000-0000000a5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000b5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '30 hours'),
  ('00000000-0000-4000-8000-0000000c5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-0000000d5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '100 hours'),
  ('00000000-0000-4000-8000-0000000e5601', '00000000-0000-4000-8000-000000015601', 'saved', now() - interval '10 hours'),
  ('00000000-0000-4000-8000-0000000f5601', '00000000-0000-4000-8000-000000015601', 'viewed', now());

select is(pg_temp.stored(), array['Cata', 'Beto', 'Ana'],
  'the likes written, the place''s row holds the three highest scores in order');
select is(
  pg_temp.stored(),
  (select array_agg(s.first_name order by s.score desc)
     from (select c.first_name,
                  power(0.5::double precision, extract(epoch from now() - a.created_at)::double precision / 3600 / 48)
                    * log10(1 + least(coalesce(i.instagram_followers_count, 100), 10000)::double precision) as score
             from public.place_activity a
             join public.consumers c on c.id = a.consumer_id
             left join public.consumer_instagram i on i.consumer_id = c.id
            where a.place_id = '00000000-0000-4000-8000-000000015601' and a.kind = 'saved'
            order by score desc
            limit 3) s),
  'the same three, in the same order, as the formula written out');
select ok(
  abs(internal.place_like_rank(now() - interval '30 hours', 5000, now(), 48, 10000, 100)
      - ln(power(0.5::double precision, 30.0 / 48) * log10(5001::double precision))) < 1e-9,
  'the rank is the natural log of the score');
select ok(
  internal.place_like_rank(now() - interval '2 hours', null, now(), 48, 10000, 100)
    = internal.place_like_rank(now() - interval '2 hours', 100, now(), 48, 10000, 100)
  and internal.place_like_rank(now() - interval '2 hours', 50000, now(), 48, 10000, 100)
    = internal.place_like_rank(now() - interval '2 hours', 10000, now(), 48, 10000, 100),
  'a null count reads the unknown value, and a count over the cap reads the cap');
select lives_ok(
  $$select internal.place_like_rank(now() - interval '400 days', 5000, now(), 1, 10000, 100)$$,
  'a like a year old with a one-hour half-life is ranked, not an underflow error');

-- ━━━ What the reader answers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.answered(), array['CL', 'BR', 'A'],
  'the reader answers the stored three in order, initials on every face');
select results_eq(
  $$select first_name, avatar_url, total::int
      from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[])$$,
  $$values ('Cata'::text, null::text, 5), (null, 'https://x/beto.jpg', 5), (null, null, 5)$$,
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

-- ━━━ The parameters change the order at the next refresh ━━━━━━━━━━━━━━━━━━━━
-- H = 1: Ana 0.5 × 2.004 = 1.002, Cata 0.25 × 4 = 1.000, Beto 0.5^30 × 3.7.

select pg_temp.params(1, 10000, 100);
select is(pg_temp.answered(), array['CL', 'BR', 'A'],
  'a changed half-life does not move a row computed less than 15 minutes ago');
select pg_temp.age_row();
select is(pg_temp.answered(), array['A', 'CL', 'BR'],
  'a row older than 15 minutes is recomputed on read: the one-hour half-life puts the newest like first');
select ok(
  (select refreshed_at = now() from public.place_like_preview where place_id = '00000000-0000-4000-8000-000000015601')
    and pg_temp.stored() = array['Ana', 'Cata', 'Beto'],
  'and the recomputed three are stored, stamped now');

-- Unknown = 0: Ana's follower term is zero, so she ranks last.
select pg_temp.params(48, 10000, 0);
select pg_temp.age_row();
select is(pg_temp.answered(), array['CL', 'BR', 'DM'],
  'unknown followers set to zero drops the member with no count behind everyone with one');

-- F_max = 10: every count over 10 reads 10, so recency decides among them.
select pg_temp.params(48, 10, 100);
select pg_temp.age_row();
select is(pg_temp.answered(), array['A', 'CL', 'BR'],
  'a follower cap of 10 flattens the counts: the newer like wins');

select pg_temp.params(48, 10000, 100);
select pg_temp.age_row();
select is(pg_temp.answered(), array['CL', 'BR', 'A'], 'the first parameters again, the first order again');

-- ━━━ A like written updates the row at once ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Fer, now, unknown: 1 × log10(101) = 2.004, between Beto and Ana.

insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-0000000f5601', '00000000-0000-4000-8000-000000015601', 'saved');
select is(pg_temp.stored(), array['Cata', 'Beto', 'Fer'], 'a new like takes its seat with no wait for the 15 minutes');

delete from public.place_activity
 where consumer_id = '00000000-0000-4000-8000-0000000c5601' and place_id = '00000000-0000-4000-8000-000000015601'
   and kind = 'saved';
select is(pg_temp.stored(), array['Beto', 'Fer', 'Ana'], 'an unlike gives the seat up at once');

update public.place_activity set quiet = true
 where consumer_id = '00000000-0000-4000-8000-0000000f5601' and place_id = '00000000-0000-4000-8000-000000015601'
   and kind = 'saved';
select is(pg_temp.stored(), array['Beto', 'Ana', 'Dani'], 'so does a like turned quiet');

-- ━━━ The privacy gate ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Zoe: ten million followers, liked this second. Private.

update public.consumers set social_private = true where id = '00000000-0000-4000-8000-000000105601';
insert into public.place_activity (consumer_id, place_id, kind) values
  ('00000000-0000-4000-8000-000000105601', '00000000-0000-4000-8000-000000015601', 'saved');
select is(pg_temp.stored(), array['Beto', 'Ana', 'Dani'],
  'a private member is never stored, however high the score');

-- She goes public: no like is written, so the next refresh seats her.
update public.consumers set social_private = false where id = '00000000-0000-4000-8000-000000105601';
select pg_temp.age_row();
select is(pg_temp.answered(), array['ZV', 'BR', 'A'], 'public again, she leads from the next refresh');

-- She goes private again while the stored row still names her.
update public.consumers set social_private = true where id = '00000000-0000-4000-8000-000000105601';
select ok(
  '00000000-0000-4000-8000-000000105601' = any (
    (select consumer_ids from public.place_like_preview where place_id = '00000000-0000-4000-8000-000000015601')::uuid[]),
  'the stored row has not been recomputed yet');
select results_eq(
  $$select first_name, initials
      from public.place_recent_likers(array['00000000-0000-4000-8000-000000015601']::uuid[])$$,
  $$values ('Beto'::text, 'BR'::text), (null, 'A')$$,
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
