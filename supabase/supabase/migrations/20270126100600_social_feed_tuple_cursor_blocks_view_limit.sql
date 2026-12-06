-- MESITA-6190 — the Social feed pages without gaps, the likes bar honours
-- blocks, and signed-out views are capped.
--
--   1. place_activity_feed pages on a tuple cursor. The old cursor was one
--      time (created_at < p_before), so two events sharing a timestamp were
--      split across a page boundary and one was never shown. Order is now
--      (created_at, consumer_id, place_id, kind), all descending, and the
--      optional p_before_consumer / p_before_place / p_before_kind name the
--      last row of the page before. With only p_before the old rule holds, so
--      the Edge Function live before this deploys keeps working. The two
--      columns the feed returned for where an event happened (lat, lng) are
--      gone from the answer: nothing reads them (MESITA-6190); the table's
--      own columns are dropped in a later migration, once no live function
--      writes them (contract-drops, supabase/CLAUDE.md).
--   2. place_recent_likers takes an optional p_viewer: with one, a member the
--      viewer blocked, or who blocked the viewer, never comes back as a face.
--      Without one it answers as before. Recreated with the same name and the
--      old two arguments plus one defaulted; the old caller resolves to it.
--   3. A limit for the signed-out view: anonymous_views_per_address_place_hour,
--      60 an hour, counted per keyed hash of the caller's address and the
--      place (limit_take). Additive; on conflict do nothing keeps a number
--      Pato changed in Admin › Limits.
--
-- Safe on live data: no row is written except the limit's seed row; the two
-- functions are dropped and created in this one transaction.

-- ━━━ 1. The feed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- contract-drop-ok: unused the name stays: place_activity_feed is recreated below with the same name and the same three leading arguments (the live caller passes them by name), and the answer loses two columns the caller never reads
drop function if exists public.place_activity_feed(integer, timestamptz, uuid);

create function public.place_activity_feed(
  p_limit integer default 200,
  p_before timestamptz default null,
  p_place_id uuid default null,
  p_before_consumer uuid default null,
  p_before_place uuid default null,
  p_before_kind text default null
)
returns table(consumer_id uuid, place_id uuid, kind text, created_at timestamptz, first_name text, avatar_url text, instagram_handle text, instagram_followers_count integer, plan text, anonymous boolean, instagram boolean, birth_year integer, sex text)
language sql
stable security definer
set search_path to 'public'
as $function$
  with lim as (select least(greatest(p_limit, 1), 500) as n),
  ev as (
    (select e.consumer_id, e.place_id, 'viewed'::text as kind, e.created_at
       from public.place_events e
       join public.consumers c on c.id = e.consumer_id
      where e.kind = 'viewed'
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null
             or case
                  when p_before_consumer is null or p_before_place is null or p_before_kind is null
                    then e.created_at < p_before
                  else (e.created_at, e.consumer_id, e.place_id, 'viewed'::text)
                       < (p_before, p_before_consumer, p_before_place, p_before_kind)
                end)
        and (p_place_id is null or e.place_id = p_place_id)
      order by e.created_at desc, e.consumer_id desc, e.place_id desc
      limit (select n from lim))
    union all
    (select a.consumer_id, a.place_id, a.kind, a.created_at
       from public.place_activity a
       join public.consumers c on c.id = a.consumer_id
      where a.kind <> 'viewed'
        and not a.quiet
        and c.deleted_at is null
        and public.consumer_social_level(c) <> 'private'
        and (p_before is null
             or case
                  when p_before_consumer is null or p_before_place is null or p_before_kind is null
                    then a.created_at < p_before
                  else (a.created_at, a.consumer_id, a.place_id, a.kind)
                       < (p_before, p_before_consumer, p_before_place, p_before_kind)
                end)
        and (p_place_id is null or a.place_id = p_place_id)
      order by a.created_at desc, a.consumer_id desc, a.place_id desc, a.kind desc
      limit (select n from lim))
  )
  select ev.consumer_id, ev.place_id, ev.kind, ev.created_at,
         c.first_name,
         case when v.named then c.avatar_url end,
         public.place_shown_handle(c),
         case when v.named then i.instagram_followers_count end,
         c.plan,
         not v.named,
         v.named,
         c.birth_year::integer,
         c.sex::text
    from ev
    join public.consumers c on c.id = ev.consumer_id
    left join public.consumer_instagram i on i.consumer_id = c.id
    cross join lateral (
      select public.consumer_social_level(c) = 'instagram' as named
    ) v
   order by ev.created_at desc, ev.consumer_id desc, ev.place_id desc, ev.kind desc
   limit (select n from lim)
$function$;

comment on function public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text) is
  'Social''s feed, newest first (MESITA-2442; pages MESITA-3220; one place MESITA-3417). Ordered by (created_at, consumer_id, place_id, kind) descending; p_before with p_before_consumer, p_before_place and p_before_kind pages strictly after that row (MESITA-6190), p_before alone after that time. Private members never appear; the first name shows at the public level (MESITA-4854), photo, handle and mark only at the instagram level (MESITA-4850); birth_year and sex are for the server to shape. service_role only.';
revoke all on function public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text) to service_role;

-- ━━━ 2. The likes bar and blocks ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- contract-drop-ok: unused the name stays: place_recent_likers is recreated below with the same name and arguments plus one defaulted argument; the live caller passes its two by name
drop function if exists public.place_recent_likers(uuid[], integer);

create function public.place_recent_likers(
  p_place_ids uuid[],
  p_limit integer default 3,
  p_viewer uuid default null
) returns table (
  place_id uuid,
  created_at timestamptz,
  avatar_url text,
  sex text,
  birth_year integer,
  total bigint,
  first_name text,
  initials text
)
language sql
volatile
security definer
set search_path = public
as $$
  select internal.place_like_preview_refresh_stale(p_place_ids[1:100]);

  select t.place_id, t.liked_at, t.avatar_url, t.sex, t.birth_year,
         coalesce(k.likes, 0)::bigint as total,
         case when t.rn = 1 then nullif(btrim(t.first_name), '') end as first_name,
         nullif(upper(left(btrim(coalesce(t.first_name, '')), 1) || left(btrim(coalesce(t.last_name, '')), 1)), '') as initials
    from (
      select v.place_id, u.liked_at, c.avatar_url, c.sex, c.birth_year, c.first_name, c.last_name,
             row_number() over (partition by v.place_id order by u.pos) as rn
        from public.place_like_preview v
       cross join lateral unnest(v.consumer_ids, v.liked_ats) with ordinality as u (consumer_id, liked_at, pos)
        join public.consumers c on c.id = u.consumer_id
       where v.place_id = any (p_place_ids[1:100])
         and public.place_like_shown(c)
         and (p_viewer is null
              or not exists (
                select 1
                  from public.social_blocks b
                 where (b.consumer_id = p_viewer and b.blocked_id = u.consumer_id)
                    or (b.blocked_id = p_viewer and b.consumer_id = u.consumer_id)))
    ) t
    left join public.place_like_counts k on k.place_id = t.place_id
   where t.rn <= least(greatest(coalesce(p_limit, 3), 1), 3)
   order by t.place_id, t.rn
$$;

comment on function public.place_recent_likers(uuid[], integer, uuid) is
  'MESITA-5226, MESITA-5601: Home''s likes preview. Per place (up to 100), its stored top three shown likers (place_like_preview: ranked by recency and capped followers), each with photo, sex, birth year and initials; the first row of a place also carries the lead''s first name; and the place''s total from place_like_counts (MESITA-5587). A member who is private or deleted now is never returned; with p_viewer, neither is a member the viewer blocked or who blocked the viewer (MESITA-6190). Recomputes a stored row older than 15 minutes first. No id. service_role only.';

revoke execute on function public.place_recent_likers(uuid[], integer, uuid) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer, uuid) to service_role;

-- ━━━ 3. The signed-out view limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.app_limits (key, max, window_seconds) values
  ('anonymous_views_per_address_place_hour', 60, 3600)
on conflict (key) do nothing;
