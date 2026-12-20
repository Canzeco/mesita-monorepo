-- MESITA-7542 (Pato, 2026-12-20: "you must have analytics for views and clicks
-- and likes, not only views"): Business > Activity > Engagement draws each of
-- the three by day. Clicks and likes already come by day (place_views_days);
-- Views (place_impressions, a count per hour and source) did not, and nothing
-- said where a card was seen. Two reads, counts only: neither says who.

create function public.place_impressions_days(
  p_place_id uuid,
  p_timezone text,
  p_days integer default 30
) returns table (day date, impressions bigint)
language sql
stable security definer
set search_path to 'public'
as $function$
  with today as (
    select (now() at time zone p_timezone)::date as d
  ), days as (
    select (today.d - n)::date as day
      from today, generate_series(0, least(greatest(p_days, 1), 366) - 1) n
  )
  select days.day, coalesce(sum(i.impressions), 0)::bigint
    from days
    left join public.place_impressions i
      on i.place_id = p_place_id
     and (i.hour at time zone p_timezone)::date = days.day
   group by days.day
   order by days.day
$function$;

comment on function public.place_impressions_days(uuid, text, integer) is
  'MESITA-7542: a place''s impressions per day in its timezone, the last p_days days, empty days included. service_role only.';

revoke all on function public.place_impressions_days(uuid, text, integer) from public;
revoke execute on function public.place_impressions_days(uuid, text, integer) from anon, authenticated;
grant execute on function public.place_impressions_days(uuid, text, integer) to service_role;

create function public.place_impressions_sources(p_place_id uuid, p_since timestamptz default null)
returns table (source text, impressions bigint)
language sql
stable security definer
set search_path to 'public'
as $function$
  select i.source, sum(i.impressions)::bigint
    from public.place_impressions i
   where i.place_id = p_place_id
     and (p_since is null or i.hour >= date_trunc('hour', p_since))
   group by i.source
$function$;

comment on function public.place_impressions_sources(uuid, timestamptz) is
  'MESITA-7542: a place''s impressions by where the card was seen (home, search, memo, social) since an instant, or all. service_role only.';

revoke all on function public.place_impressions_sources(uuid, timestamptz) from public;
revoke execute on function public.place_impressions_sources(uuid, timestamptz) from anon, authenticated;
grant execute on function public.place_impressions_sources(uuid, timestamptz) to service_role;
