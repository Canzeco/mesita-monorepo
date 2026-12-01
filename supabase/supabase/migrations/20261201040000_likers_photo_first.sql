-- MESITA-5344 — Home's like bar: the faces are the newest likers WITH A PHOTO
-- first, then the newest without one. Pato, 2026-11-30: "use the last 3 people
-- with profile photo that liked the place … e.g. 2 persons with pp liked this,
-- but only 2, then use those 2 and also the last person with no profile photo".
--
-- Same function, same arguments, same columns and the same privacy filter as
-- MESITA-5226 (20261129220000_place_recent_likers.sql); only the ranking
-- changes. The total still counts every shown liker.
--
-- Rollback: re-run 20261129220000_place_recent_likers.sql.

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
             row_number() over (
               partition by a.place_id
               order by (c.avatar_url is null or btrim(c.avatar_url) = ''), a.created_at desc, a.consumer_id
             ) as rn,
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
  'MESITA-5226, MESITA-5344: Home''s like bar. Per place (up to 100), the non-private likers (at most 5), the newest with a photo first, then the newest without one: photo, sex, birth year, Class, and the place''s total. No id, no name. service_role only.';

revoke execute on function public.place_recent_likers(uuid[], integer) from public, anon, authenticated;
grant execute on function public.place_recent_likers(uuid[], integer) to service_role;
