-- MESITA-6197 — places with no city no longer share one growth market.
--
-- discovery_growth_bases grouped places by lower(btrim(coalesce(city, ''))),
-- so every place without a city fell into the same '' market: unrelated
-- places across the catalog counted as one city cohort, and a place's growth
-- percentile was ranked against strangers. A place with no city is now in no
-- market (market is NULL): the family and city cohorts join on market, and a
-- NULL never joins, so it takes the fallback path every place without enough
-- peers already takes (kind 'fallback', no growth base, scored on the
-- established base alone). The only change to the function is the market
-- expression; everything else is the body that is live.
--
-- Idempotent (create or replace; grants stay). Rollback: put coalesce back as
-- lower(btrim(coalesce(p.city, ''))).

create or replace function public.discovery_growth_bases(p_require_active boolean, p_known_families text[], p_now timestamp with time zone default now())
 returns table(place_id uuid, elapsed_days double precision, growth_base double precision, kind text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with gated as (
    select p.id,
           nullif(lower(btrim(coalesce(p.city, ''))), '') as market,
           (
             select f
               from unnest(public.place_family_keys(p.family_keys, null::jsonb, null::text)) as f
              where f <> 'undefined'
                and f = any (coalesce(p_known_families, '{}'::text[]))
              limit 1
           ) as category,
           case
             when pgo.google_stars_overall is null
               or pgo.google_review_count is null
               or pgo.google_review_count <= 0 then 0::double precision
             else greatest(0::double precision, pgo.google_stars_overall::double precision)
                  * pgo.google_review_count::double precision
           end as established,
           nullif(btrim(pgo.google_place_id), '') as google_place_id
      from public.places p
      join public.place_google pgo on pgo.place_id = p.id
     where p.status = 'active'
       and p.content_status = 'ready'
       and (not coalesce(p_require_active, false) or p.business_status = 'OPERATIONAL')
       and public.place_family_keys(p.family_keys, null::jsonb, null::text) && coalesce(p_known_families, '{}'::text[])
  ),
  obs as materialized (
    select o.place_id, o.google_place_id, o.observed_at, o.review_count
      from public.google_review_observations o
     where o.observed_at >= p_now - interval '90 days'
       and o.observed_at <= p_now
  ),
  spans as (
    select g.id,
           count(*)::int as n,
           extract(epoch from (max(o.observed_at) - min(o.observed_at))) / 86400.0 as elapsed_days,
           (array_agg(o.review_count order by o.observed_at asc))[1] as earliest_count,
           (array_agg(o.review_count order by o.observed_at desc))[1] as latest_count
      from gated g
      join obs o
        on o.place_id = g.id
       and o.google_place_id = g.google_place_id
     where g.google_place_id is not null
     group by g.id
  ),
  vel as (
    select g.id, g.market, g.category, g.established, s.elapsed_days,
           case
             when s.n >= 2 and s.elapsed_days >= 7
               then (s.latest_count - s.earliest_count)::double precision / s.elapsed_days
             else null
           end as velocity,
           case
             when s.id is null or s.n < 2 then 'missing'
             when s.elapsed_days < 7 then 'short'
             else null
           end as early_kind
      from gated g
      left join spans s on s.id = g.id
  ),
  positive as (
    select * from vel where velocity > 0
  ),
  family_counts as (
    select market, category, count(*)::int as n
      from positive
     group by market, category
  ),
  city_counts as (
    select market, count(*)::int as n
      from positive
     group by market
  ),
  chosen as (
    select v.*,
           case
             when v.early_kind is not null then v.early_kind
             when v.velocity <= 0 then 'flat'
             when coalesce(fc.n, 0) >= 8 then 'family'
             when coalesce(cc.n, 0) >= 8 then 'city'
             else 'fallback'
           end as cohort
      from vel v
      left join family_counts fc
        on fc.market = v.market and fc.category is not distinct from v.category
      left join city_counts cc on cc.market = v.market
  ),
  pct as (
    select c.*,
           case
             when c.cohort = 'flat' then 0::double precision
             when c.cohort in ('family', 'city') then (
               select case
                        when count(*) <= 1 then 0.5
                        else (
                          count(*) filter (where p.velocity < c.velocity)::double precision
                          + 0.5 * (count(*) filter (where p.velocity = c.velocity) - 1)
                        ) / (count(*) - 1)
                      end
                 from positive p
                where p.market = c.market
                  and (c.cohort = 'city' or p.category is not distinct from c.category)
             )
             else null
           end as pct
      from chosen c
  ),
  scaled as (
    select t.id, t.elapsed_days, t.cohort,
           case
             when t.cohort = 'flat' then 0::double precision
             when t.cohort in ('family', 'city') and t.pct is not null then (
               select percentile_cont(least(1.0, greatest(0.0, t.pct)))
                        within group (order by g.established)
                 from gated g
                where g.established > 0
                  and g.market = t.market
                  and (t.cohort = 'city' or g.category is not distinct from t.category)
             )
             else null
           end as growth_base
      from pct t
  )
  select s.id,
         s.elapsed_days,
         s.growth_base,
         case
           when s.cohort in ('family', 'city') and s.growth_base is null then 'fallback'
           when s.cohort in ('family', 'city') then 'grow'
           else s.cohort
         end
    from scaled s
$function$;
