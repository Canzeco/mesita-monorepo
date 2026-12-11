-- MESITA-6754: Business › Analytics › Views follows the page's period. The
-- summary takes p_since (null: all time); the one-argument call keeps its
-- answer, so a caller that sends no period sees no change.

drop function if exists public.place_views_summary(uuid);

create or replace function public.place_views_summary(p_place_id uuid, p_since timestamptz default null)
returns table (
  views bigint,
  anonymous bigint,
  viewers bigint,
  returning_viewers bigint,
  views_7d bigint,
  views_30d bigint,
  viewers_30d bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with v as (
    select consumer_id, created_at
      from public.place_views_events(p_place_id)
     where kind = 'viewed'
       and (p_since is null or created_at >= p_since)
  ),
  per_guest as (
    select consumer_id, count(distinct (created_at at time zone 'UTC')::date) as days
      from v where consumer_id is not null group by consumer_id
  )
  select
    (select count(*) from v),
    (select count(*) from v where consumer_id is null),
    (select count(*) from per_guest),
    (select count(*) from per_guest where days > 1),
    (select count(*) from v where created_at >= now() - interval '7 days'),
    (select count(*) from v where created_at >= now() - interval '30 days'),
    (select count(distinct consumer_id) from v
      where consumer_id is not null and created_at >= now() - interval '30 days')
$$;

comment on function public.place_views_summary(uuid, timestamptz) is
  'MESITA-4675/6754: Business › Views analytics from every view event of the place since p_since (null: all time). service_role only.';

revoke all on function public.place_views_summary(uuid, timestamptz) from public;
revoke execute on function public.place_views_summary(uuid, timestamptz) from anon, authenticated;
grant execute on function public.place_views_summary(uuid, timestamptz) to service_role;
