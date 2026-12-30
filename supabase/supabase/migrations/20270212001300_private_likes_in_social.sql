-- MESITA-8173 — a Private member's like shows in Social as "A private user"
-- (Pato, 2026-12-30).
--
--   1. app_config.social_private_likes_since: the moment this runs, written
--      once. A like made before it stays out while its member is Private. It
--      never moves: the column is filled only where it is null, and nothing
--      else writes it. Null (no app_config row) shows no private like.
--   2. social_feed_page: one read of Home's Social, all places.
--   3. social_place_page: one read of one place's Social tab.
--
-- WHO APPEARS is consumer_social_level's rule, read now and never stored, but
-- written as a join on consumers: that function runs once a row and Postgres
-- cannot inline it. social_private_likes.test.sql holds the two together.
--   public or instagram   as today
--   private by choice     only a like, only since the moment above, only once
--                         its UTC day is over, as a row with no identity at all
--   under 18, no birth year, the test guest, a deleted account   never
--
-- A PRIVATE ROW answers null for every identity column, consumer_id included,
-- so nothing downstream can name its member or match a block against it (a row
-- missing for the one viewer who blocked someone would say whose it was).
-- created_at is the start of its UTC day. cursor_id and cursor_at are the real
-- row, only for the cursor the Edge Function seals; they never leave it.
--
-- NOT BEFORE ITS DAY IS OVER. Shown at once, a private like would tell its
-- minute to anyone who reads the list again and again, and likes that appear
-- together would be one person's. So a day's private likes all appear together,
-- at the next UTC midnight, in both reads. (The place page's Mesita Likes reads
-- place_like_counts, Public members only, so it does not move for one either.)
--
-- ORDER. Both reads order by what a row shows: public events by their time,
-- each day's private likes after that day's public events. So where a page or
-- the feed's pool of 500 ends depends on a private like's day and never on its
-- hour. Inside one day private likes follow their real time (the index's
-- order), which tells nothing on one place's tab, where they read the same;
-- the Edge Function orders the feed's by place and drops a day cut in half.
--
-- place_activity_feed stays as it is for the Edge Function live until this
-- one deploys (it would send a private row's time whole). Nothing calls it
-- after that; a later migration drops it.
--
-- The Realtime topic feed:all still announces public likes only: an event at
-- the moment of a private like would tell its time.
--
-- Rollback: drop the two functions, then the column.

-- ━━━ 1. Since when ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.app_config
  add column if not exists social_private_likes_since timestamptz;

update public.app_config
   set social_private_likes_since = now()
 where id = 1
   and social_private_likes_since is null;

comment on column public.app_config.social_private_likes_since is
  'MESITA-8173: when private likes began to show in Social as "A private user". Written once, by the migration that added it; never move it: an older like of a Private member would appear. Read by social_feed_page and social_place_page. Null shows none.';

-- ━━━ 2. Home's Social ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Two walks of the time indexes, each ending at the page size. A private like
-- can only be on this page when its whole day is at or after the page's last
-- public event, so the second walk never goes below that.

create function public.social_feed_page(
  p_limit integer default 200,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_before_place uuid default null,
  p_before_kind text default null,
  p_before_private boolean default false
)
returns table(consumer_id uuid, place_id uuid, kind text, created_at timestamptz, private boolean, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text, cursor_id uuid, cursor_at timestamptz)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with k as (
    select least(greatest(p_limit, 1), 500) as n,
           -- After a private like of day D: public events before D. After a
           -- public event: private likes of its day and before.
           case when p_before is null then 'infinity'::timestamptz
                when p_before_private then date_trunc('day', p_before, 'UTC')
                else p_before end as public_hi,
           case when p_before is null then 'infinity'::timestamptz
                when p_before_private then p_before
                else date_trunc('day', p_before, 'UTC') + interval '24 hours' end as private_hi,
           date_trunc('day', now(), 'UTC') as today,
           -- Surely 18: this year minus the birth year is 19 or more.
           extract(year from now() at time zone 'utc')::integer - 19 as adult,
           coalesce((select s.social_private_likes_since from public.app_config s where s.id = 1),
                    'infinity'::timestamptz) as since
  ),
  pub as materialized (
    select ev.* from (
      (select e.consumer_id as id, e.place_id, 'viewed'::text as kind, e.created_at as at
         from public.place_events e
         join public.consumers c on c.id = e.consumer_id
        where e.kind = 'viewed'
          and e.created_at <= (select public_hi from k)
          and (p_before is null
               or case when p_before_private then e.created_at < (select public_hi from k)
                       else (e.created_at, e.consumer_id, e.place_id, 'viewed'::text)
                            < (p_before, p_before_id, p_before_place, p_before_kind) end)
          and c.deleted_at is null
          and not c.is_test_guest
          and not c.social_private
          and c.birth_year <= (select adult from k)
        order by e.created_at desc, e.consumer_id desc, e.place_id desc
        limit (select n from k))
      union all
      (select a.consumer_id, a.place_id, a.kind, a.created_at
         from public.place_activity a
         join public.consumers c on c.id = a.consumer_id
        where a.kind = 'saved'
          and not a.quiet
          and a.created_at <= (select public_hi from k)
          and (p_before is null
               or case when p_before_private then a.created_at < (select public_hi from k)
                       else (a.created_at, a.consumer_id, a.place_id, a.kind)
                            < (p_before, p_before_id, p_before_place, p_before_kind) end)
          and c.deleted_at is null
          and not c.is_test_guest
          and not c.social_private
          and c.birth_year <= (select adult from k)
        order by a.created_at desc, a.consumer_id desc, a.place_id desc
        limit (select n from k))
    ) ev
    order by ev.at desc, ev.id desc, ev.place_id desc, ev.kind desc
    limit (select n from k)
  ),
  -- The first instant of the first day that is whole after the page's last
  -- public event; everything when the public events end on this page.
  low as (
    select greatest(
             (select since from k),
             case when count(*) = (select n from k)
                  then date_trunc('day', min(pub.at) + interval '24 hours' - interval '1 microsecond', 'UTC')
                  else '-infinity'::timestamptz end) as at
      from pub
  ),
  priv as (
    select a.consumer_id as id, a.place_id, a.kind, a.created_at as at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.kind = 'saved'
       and not a.quiet
       and a.created_at >= (select at from low)
       and a.created_at <= (select private_hi from k)
       and a.created_at < (select today from k)
       and (p_before is null
            or case when p_before_private
                    then (a.created_at, a.consumer_id, a.place_id) < (p_before, p_before_id, p_before_place)
                    else a.created_at < (select private_hi from k) end)
       and c.deleted_at is null
       and not c.is_test_guest
       and c.social_private
       and c.birth_year <= (select adult from k)
     order by a.created_at desc, a.consumer_id desc, a.place_id desc
     limit (select n from k)
  ),
  page as (
    select ev.*
      from (select pub.id, pub.place_id, pub.kind, pub.at, pub.at as shown_at, false as private from pub
            union all
            select priv.id, priv.place_id, priv.kind, priv.at, date_trunc('day', priv.at, 'UTC'), true from priv) ev
     order by ev.shown_at desc, ev.private, ev.at desc, ev.id desc, ev.place_id desc, ev.kind desc
     limit (select n from k)
  )
  select w.id, p.place_id, p.kind, p.shown_at, p.private,
         w.first_name,
         case when w.named then w.avatar_url end,
         w.instagram_handle,
         w.instagram_followers_count,
         w.plan,
         w.named is not true,
         w.named is true,
         w.birth_year,
         w.sex,
         p.id,
         p.at
    from page p
    -- No member is read for a private like: every column of w is null. The
    -- limit makes it one key lookup a row, never a scan of the members.
    left join lateral (
      select c.id, c.first_name, c.avatar_url, c.plan, c.birth_year::integer as birth_year, c.sex::text as sex,
             i.instagram_handle, i.instagram_followers_count, i.consumer_id is not null as named
        from public.consumers c
        left join public.consumer_instagram i
          on i.consumer_id = c.id
         and i.instagram_handle is not null
         and i.instagram_verified_at is not null
         and i.instagram_handle_shown is true
       where c.id = p.id
         and not p.private
       limit 1
    ) w on true
   order by p.shown_at desc, p.private, p.at desc, p.id desc, p.place_id desc, p.kind desc
$function$;

comment on function public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean) is
  'MESITA-8173: Home''s Social, one read: opens and likes of every place, newest first, each UTC day''s private likes after that day''s public events; p_before (a row''s cursor_at) with p_before_id, p_before_place, p_before_kind and p_before_private pages strictly after that row. A Public member as in place_activity_feed. A Private member''s like, since app_config.social_private_likes_since and once its UTC day is over, is a row with private true, no identity and created_at cut to that day. cursor_id and cursor_at are for the cursor only and never leave the Edge Function. service_role only.';
revoke all on function public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean) to service_role;

-- ━━━ 3. One place's Social tab ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Public events by their time, each day's private likes after them. Two walks
-- of the same (place_id, created_at) indexes, each ending at the page size:
-- a private like can only be on this page when its whole day is at or after
-- the page's last public event, so the second walk never goes below that.
-- Private likes of one place and day read the same, so the real time that
-- orders them shows nothing.

create function public.social_place_page(
  p_place_id uuid,
  p_limit integer default 50,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_before_kind text default null,
  p_before_private boolean default false
)
returns table(consumer_id uuid, place_id uuid, kind text, created_at timestamptz, private boolean, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text, cursor_id uuid, cursor_at timestamptz)
language sql
stable security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with k as (
    select least(greatest(p_limit, 1), 500) as n,
           -- After a private like of day D: public events before D. After a
           -- public event: private likes of its day and before.
           case when p_before is null then 'infinity'::timestamptz
                when p_before_private then date_trunc('day', p_before, 'UTC')
                else p_before end as public_hi,
           case when p_before is null then 'infinity'::timestamptz
                when p_before_private then p_before
                else date_trunc('day', p_before, 'UTC') + interval '24 hours' end as private_hi,
           date_trunc('day', now(), 'UTC') as today,
           extract(year from now() at time zone 'utc')::integer - 19 as adult,
           coalesce((select s.social_private_likes_since from public.app_config s where s.id = 1),
                    'infinity'::timestamptz) as since
  ),
  pub as materialized (
    select ev.* from (
      (select e.consumer_id as id, 'viewed'::text as kind, e.created_at as at
         from public.place_events e
         join public.consumers c on c.id = e.consumer_id
        where e.place_id = p_place_id
          and e.kind = 'viewed'
          and e.created_at <= (select public_hi from k)
          and (p_before is null
               or case when p_before_private then e.created_at < (select public_hi from k)
                       else (e.created_at, e.consumer_id, 'viewed'::text) < (p_before, p_before_id, p_before_kind) end)
          and c.deleted_at is null
          and not c.is_test_guest
          and not c.social_private
          and c.birth_year <= (select adult from k)
        order by e.created_at desc, e.consumer_id desc
        limit (select n from k))
      union all
      (select a.consumer_id, a.kind, a.created_at
         from public.place_activity a
         join public.consumers c on c.id = a.consumer_id
        where a.place_id = p_place_id
          and a.kind = 'saved'
          and not a.quiet
          and a.created_at <= (select public_hi from k)
          and (p_before is null
               or case when p_before_private then a.created_at < (select public_hi from k)
                       else (a.created_at, a.consumer_id, a.kind) < (p_before, p_before_id, p_before_kind) end)
          and c.deleted_at is null
          and not c.is_test_guest
          and not c.social_private
          and c.birth_year <= (select adult from k)
        order by a.created_at desc, a.consumer_id desc
        limit (select n from k))
    ) ev
    order by ev.at desc, ev.id desc, ev.kind desc
    limit (select n from k)
  ),
  -- The first instant of the first day that is whole after the page's last
  -- public event; everything when the public events end on this page.
  low as (
    select greatest(
             (select since from k),
             case when count(*) = (select n from k)
                  then date_trunc('day', min(pub.at) + interval '24 hours' - interval '1 microsecond', 'UTC')
                  else '-infinity'::timestamptz end) as at
      from pub
  ),
  priv as (
    select a.consumer_id as id, a.kind, a.created_at as at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.place_id = p_place_id
       and a.kind = 'saved'
       and not a.quiet
       and a.created_at >= (select at from low)
       and a.created_at <= (select private_hi from k)
       and a.created_at < (select today from k)
       and (p_before is null
            or case when p_before_private then (a.created_at, a.consumer_id) < (p_before, p_before_id)
                    else a.created_at < (select private_hi from k) end)
       and c.deleted_at is null
       and not c.is_test_guest
       and c.social_private
       and c.birth_year <= (select adult from k)
     order by a.created_at desc, a.consumer_id desc
     limit (select n from k)
  ),
  page as (
    select ev.*
      from (select pub.id, pub.kind, pub.at, pub.at as shown_at, false as private from pub
            union all
            select priv.id, priv.kind, priv.at, date_trunc('day', priv.at, 'UTC'), true from priv) ev
     order by ev.shown_at desc, ev.private, ev.at desc, ev.id desc, ev.kind desc
     limit (select n from k)
  )
  select w.id, p_place_id, p.kind, p.shown_at, p.private,
         w.first_name,
         case when w.named then w.avatar_url end,
         w.instagram_handle,
         w.instagram_followers_count,
         w.plan,
         w.named is not true,
         w.named is true,
         w.birth_year,
         w.sex,
         p.id,
         p.at
    from page p
    left join lateral (
      select c.id, c.first_name, c.avatar_url, c.plan, c.birth_year::integer as birth_year, c.sex::text as sex,
             i.instagram_handle, i.instagram_followers_count, i.consumer_id is not null as named
        from public.consumers c
        left join public.consumer_instagram i
          on i.consumer_id = c.id
         and i.instagram_handle is not null
         and i.instagram_verified_at is not null
         and i.instagram_handle_shown is true
       where c.id = p.id
         and not p.private
       limit 1
    ) w on true
   order by p.shown_at desc, p.private, p.at desc, p.id desc, p.kind desc
$function$;

comment on function public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean) is
  'MESITA-8173: one place''s Social tab, one read: its opens and likes newest first, each UTC day''s private likes after that day''s public events. Rows as social_feed_page answers them. p_before (a row''s cursor_at) with p_before_id, p_before_kind and p_before_private pages strictly after that row. cursor_id and cursor_at never leave the Edge Function. service_role only.';
revoke all on function public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean) to service_role;
