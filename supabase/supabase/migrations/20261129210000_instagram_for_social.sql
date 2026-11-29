-- MESITA-5222 — Instagram is back, for Social only. Pato, 2026-11-29:
-- "Include Instagram again. just for the social discovery. When new users
-- signs, ask for instagram."
--
-- 1. consumer_social_level is private | public | instagram again. instagram =
--    an adult, not private, with a handle added and chosen to show
--    (instagram_handle_shown). Unproved handles may show (MESITA-4858); the
--    DM proof stays the badge and the VIP path. The test guest stays private.
--    The feed and the person card (place_activity_feed,
--    place_activity_history_by) name, photograph and handle a member at the
--    instagram level through place_shown_handle and their `named` column; no
--    body of theirs changes.
-- 2. place_activity_people: every Public member by first name (MESITA-4863),
--    with the photo and handle at the instagram level.
-- 3. VIP is unchanged: codes, or a DM-proved account the guest let Mesita
--    check (guest_class).
--
-- Rollback: 20261125110000's consumer_social_level and 20261124160000's
-- place_activity_people.

create or replace function public.consumer_social_level(c public.consumers)
returns text
language sql
stable
as $function$
  select case
           when c.is_test_guest
             or c.social_private
             or c.birth_year is null
             or extract(year from now() at time zone 'utc')::integer - c.birth_year < 19
             then 'private'
           when c.instagram_handle is not null
            and c.instagram_verified_at is not null
            and c.instagram_handle_shown is true
             then 'instagram'
           else 'public'
         end
$function$;
comment on function public.consumer_social_level(public.consumers) is
  'MESITA-5222: private | public | instagram, what other guests see in Social. Minors (not surely 18 by birth year), guests with no birth year and the test guest are always private. instagram = a handle added and shown: photo, first name and @handle. The same rule as _shared/social-level.ts. service_role only.';

create or replace function public.place_activity_people(
  p_place_id uuid,
  p_limit integer default 5
) returns table (
  consumer_id uuid,
  kind text,
  created_at timestamptz,
  first_name text,
  avatar_url text,
  instagram_handle text,
  instagram_followers_count integer,
  guest_class text,
  plan text,
  total bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
    select distinct on (a.consumer_id)
           a.consumer_id, a.kind, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.place_id = p_place_id
       and a.kind = 'saved'
       and not a.quiet
       and c.deleted_at is null
       and public.consumer_social_level(c) <> 'private'
     order by a.consumer_id, a.created_at desc
  )
  select l.consumer_id, l.kind, l.created_at,
         c.first_name,
         case when public.consumer_social_level(c) = 'instagram' then c.avatar_url end,
         public.place_shown_handle(c),
         null::integer, c.guest_class, c.plan,
         count(*) over () as total
    from latest l
    join public.consumers c on c.id = l.consumer_id
   order by l.created_at desc
   limit greatest(p_limit, 1)
$$;
comment on function public.place_activity_people(uuid, integer) is
  'The place profile''s people line: the latest like of each Public member, first name, with photo and handle at the instagram level (MESITA-5222), newest first, with the total. service_role only.';
revoke execute on function public.place_activity_people(uuid, integer) from public, anon, authenticated;
grant execute on function public.place_activity_people(uuid, integer) to service_role;
