-- MESITA-5226 — Home's white "like this" bar. Pato, 2026-11-29: "just show the
-- last 3 persons that liked the place, whatever the profile picture is. If
-- they don't have, then age and sex."
--
-- place_recent_likers: for a page of places at once, the newest likers of each
-- (the same people as place_activity_people's line: a like, not quiet, not
-- deleted, not private), with the photo whatever their level, their age and sex
-- facts and Class, and the place's total. No consumer id and no name leave.
-- consumer-web-list-catalog calls it once per page; service_role only.
--
-- Rollback: drop function public.place_recent_likers(uuid[], integer).

create or replace function public.place_recent_likers(
  p_place_ids uuid[],
  p_limit integer default 3
) returns table (
  place_id uuid,
  created_at timestamptz,
  avatar_url text,
  sex text,
  birth_year integer,
  guest_class text,
  total bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select t.place_id, t.created_at, t.avatar_url, t.sex, t.birth_year, t.guest_class, t.total
    from (
      select a.place_id, a.created_at, c.avatar_url, c.sex, c.birth_year, c.guest_class,
             row_number() over (partition by a.place_id order by a.created_at desc, a.consumer_id) as rn,
             count(*) over (partition by a.place_id) as total
        from public.place_activity a
        join public.consumers c on c.id = a.consumer_id
       where a.place_id = any (p_place_ids[1:100])
         and a.kind = 'saved'
         and not a.quiet
         and c.deleted_at is null
         and public.consumer_social_level(c) <> 'private'
    ) t
   where t.rn <= least(greatest(coalesce(p_limit, 3), 1), 5)
   order by t.place_id, t.rn
$$;
comment on function public.place_recent_likers(uuid[], integer) is
  'MESITA-5226: Home''s like bar. Per place (up to 100), the newest non-private likers (at most 5): photo, sex, birth year, Class, and the place''s total. No id, no name. service_role only.';
revoke execute on function public.place_recent_likers(uuid[], integer) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer) to service_role;
