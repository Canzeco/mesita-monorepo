-- MESITA-5450 4d: places.state, content_state and business_state become
-- status, content_status and business_status. Expand half: the new columns
-- are copies the sync trigger keeps equal to the old ones both ways, so the
-- functions deployed before this PR (writing the old names) and after it
-- (writing the new ones) agree during the deploy window. The SQL functions,
-- the RLS policy and the indexes read the new names from here on; the next
-- PR drops the old columns and the trigger.
--
-- decision: Edge Function and app field names stay state / content_state /
-- business_state: the place door (place-doc.ts) and reader (place-read.ts)
-- map them onto the new columns, so the JSON every app reads is unchanged.

alter table public.places
  add column status public.place_state,
  add column content_status public.content_state,
  add column business_status text
    check (business_status is null or business_status = any (array['OPERATIONAL', 'CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY']));

-- The copy must not stamp updated_at (the enrichment's version stamp).
alter table public.places disable trigger places_set_updated_at;
update public.places set status = state, content_status = content_state, business_status = business_state;
alter table public.places enable trigger places_set_updated_at;

-- Old and new names stay equal. Runs first among the BEFORE triggers.
create function public.places_status_sync()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := coalesce(new.status, new.state);
    new.content_status := coalesce(new.content_status, new.content_state);
    new.business_status := coalesce(new.business_status, new.business_state);
  else
    if new.status is distinct from old.status then new.state := new.status;
    elsif new.state is distinct from old.state then new.status := new.state; end if;
    if new.content_status is distinct from old.content_status then new.content_state := new.content_status;
    elsif new.content_state is distinct from old.content_state then new.content_status := new.content_state; end if;
    if new.business_status is distinct from old.business_status then new.business_state := new.business_status;
    elsif new.business_state is distinct from old.business_state then new.business_status := new.business_state; end if;
  end if;
  new.state := new.status;
  new.content_state := new.content_status;
  new.business_state := new.business_status;
  return new;
end;
$$;
create trigger places_0_status_sync before insert or update on public.places
  for each row execute function public.places_status_sync();

-- contract-drop-ok: unused status and content_status are new in this migration; the sync trigger fills them from the old columns on every base-code insert
alter table public.places
  alter column status set not null,
  alter column content_status set not null;

create index places_status_idx on public.places (status);
create index places_content_status_idx on public.places (content_status);

grant select (status, content_status, business_status) on public.places to anon, authenticated;

drop policy places_select_public_visible on public.places;
create policy places_select_public_visible on public.places
  for select to anon, authenticated
  using (status = 'active'::public.place_state
         and content_status = any (array['ready'::public.content_state, 'generating'::public.content_state, 'failed'::public.content_state]));

drop trigger pulsing_off_disables_the_place on public.places;
CREATE OR REPLACE FUNCTION public.catalog_rank_lanes(p_lat double precision, p_lng double precision, p_organic_half_km double precision, p_organic_distance_exp double precision, p_organic_stars_exp double precision, p_organic_google_exp double precision, p_organic_premier_exp double precision, p_ad_half_km double precision, p_ad_distance_exp double precision, p_ad_stars_exp double precision, p_ad_google_exp double precision, p_ad_premier_exp double precision, p_premier_1 double precision, p_premier_2 double precision, p_families text[], p_known_families text[], p_require_active boolean, p_organic_fsq_factor double precision DEFAULT 1, p_organic_fsq_exp double precision DEFAULT 20, p_ad_fsq_factor double precision DEFAULT 1, p_ad_fsq_exp double precision DEFAULT 20, p_organic_offers_exp double precision DEFAULT 0, p_ad_offers_exp double precision DEFAULT 0, p_organic_timing_exp double precision DEFAULT 0, p_ad_timing_exp double precision DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with growth as (
    select * from public.discovery_growth_bases(coalesce(p_require_active, false), p_known_families)
  ),
  cap as (
    select coalesce((
      select case
               when (c.discovery_config #>> '{params,mix,growthWeightCap}') ~ '^[0-9]+(\.[0-9]+)?$'
                 then least(0.8::double precision, greatest(0::double precision,
                        (c.discovery_config #>> '{params,mix,growthWeightCap}')::double precision))
               else 0.5::double precision
             end
        from public.app_config c
       where c.id = 1
    ), 0.5::double precision) as cap
  ),
  gated as (
    select p.id,
           p.lat::double precision as lat,
           p.lng::double precision as lng,
           pgo.google_stars_overall::double precision as stars,
           pgo.google_review_count::double precision as reviews,
           coalesce(p.boost_tier, 0) as tier,
           public.place_family_keys(p.family_keys, null::jsonb, null::text) as family_keys,
           pfs.foursquare_popularity::double precision as fsq,
           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      (case when coalesce(ps.voucher_200, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_1000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_5000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_welcome, false) then 1 else 0 end)
                    else 0 end::double precision
               from public.place_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,
           -- Timing (MESITA-5421): Rush now, six periods from this hour, read
           -- only when a lane's exponent is above 0. Null = no hours = closed (MESITA-5318).
           case
             when greatest(coalesce(p_organic_timing_exp, 0), coalesce(p_ad_timing_exp, 0)) > 0
               then public.discovery_availability(p.hours, p.timezone, p.lng::double precision, now(), pen.visiting_weights)
           end as avail
      from public.places p
      join public.place_google pgo on pgo.place_id = p.id
      join public.place_foursquare pfs on pfs.place_id = p.id
      join public.place_enrichment pen on pen.place_id = p.id
     where p.status = 'active'
       and p.content_status = 'ready'
       and (not coalesce(p_require_active, false) or p.business_status = 'OPERATIONAL')
       and (coalesce(cardinality(p_families), 0) = 0 or public.place_family_keys(p.family_keys, null::jsonb, null::text) && p_families)
  ),
  measured as (
    select g.*,
           case
             when p_lat is null or p_lng is null or g.lat is null or g.lng is null then null
             else 2 * 6371 * asin(least(1, sqrt(
               power(sin(radians(g.lat - p_lat) / 2), 2) +
               cos(radians(p_lat)) * cos(radians(g.lat)) *
               power(sin(radians(g.lng - p_lng) / 2), 2)
             )))
           end as km,
           (case g.tier when 2 then p_premier_2 when 1 then p_premier_1 else 1 end)::double precision as factor
      from gated g
     where g.family_keys && coalesce(p_known_families, '{}'::text[])
  ),
  parts as (
    select m.*,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when p_organic_half_km is null or p_organic_half_km <= 0 then 0
              else 1 / (1 + power(m.km / p_organic_half_km, p_organic_distance_exp))
            end) as prox_organic,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when p_ad_half_km is null or p_ad_half_km <= 0 then 0
              else 1 / (1 + power(m.km / p_ad_half_km, p_ad_distance_exp))
            end) as prox_ad,
           public.discovery_growth_weight(gr.elapsed_days, (select cap from cap), gr.kind) as w,
           case
             when m.stars is null or m.reviews is null or m.reviews <= 0 then 0::double precision
             else greatest(0::double precision, m.stars) * m.reviews
           end as established,
           coalesce(gr.growth_base, 0::double precision) as growth_base
      from measured m
      left join growth gr on gr.place_id = m.id
  ),
  scored as (
    select p.*,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, p_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, p_organic_fsq_factor, p_organic_fsq_exp)
            end) as pop_organic,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, p_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, p_ad_fsq_factor, p_ad_fsq_exp)
            end) as pop_ad
      from parts p
  ),
  organic as (
    select x.id,
           x.km,
           x.prox_organic * x.pop_organic * power(x.factor, coalesce(p_organic_premier_exp, 0))
           * (case
                when coalesce(p_organic_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, p_organic_offers_exp)
              end)
           * (case
                when coalesce(p_organic_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), p_organic_timing_exp)
              end) as final
      from scored x
  ),
  inorganic as (
    select x.id,
           x.km,
           x.tier,
           x.prox_ad * x.pop_ad * power(x.factor, coalesce(p_ad_premier_exp, 0))
           * (case
                when coalesce(p_ad_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, p_ad_offers_exp)
              end)
           * (case
                when coalesce(p_ad_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), p_ad_timing_exp)
              end) as final
      from scored x
  )
  select jsonb_build_object(
    'read', (select count(*) from gated),
    'ids', coalesce(
      (select jsonb_agg(o.id order by o.final desc nulls last, o.km asc nulls last, o.id::text collate "C" asc)
         from organic o),
      '[]'::jsonb),
    'inorganic', coalesce(
      (select jsonb_agg(i.id order by i.final desc nulls last, i.km asc nulls last, i.id::text collate "C" asc)
         from inorganic i),
      '[]'::jsonb),
    'premier', coalesce(
      (select jsonb_agg(i.id order by i.final desc nulls last, i.km asc nulls last, i.id::text collate "C" asc)
         from inorganic i
        where i.tier in (1, 2)),
      '[]'::jsonb),
    'inorganic_total', (select count(*) from inorganic)
  );
$function$;

CREATE OR REPLACE FUNCTION public.deep_knn(p_query text, p_limit integer, p_min_similarity double precision, p_require_active boolean)
 RETURNS TABLE(id uuid, slug text, name text, address text, family_keys text[], google_stars_overall double precision, google_review_count integer, description text, embedding text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  with q as (select p_query::extensions.vector as v)
  select p.id,
         p.slug,
         p.name,
         p.address,
         public.place_family_keys(p.family_keys, null::jsonb, null::text),
         pgo.google_stars_overall::double precision,
         pgo.google_review_count,
         p.description,
         pen.embedding::text
    from public.places p
    join public.place_google pgo on pgo.place_id = p.id
    join public.place_enrichment pen on pen.place_id = p.id
    cross join q
   where p.status = 'active'
     and p.content_status = 'ready'
     and pen.embedding is not null
     and extensions.vector_dims(pen.embedding) = extensions.vector_dims(q.v)
     and (not coalesce(p_require_active, false) or p.business_status = 'OPERATIONAL')
     and (coalesce(p_min_similarity, 0) <= 0
          or 1 - (pen.embedding operator(extensions.<=>) q.v) >= p_min_similarity)
   order by pen.embedding operator(extensions.<=>) q.v asc,
            p.name asc,
            p.id asc
   limit greatest(1, least(coalesce(p_limit, 5), 100));
$function$;

CREATE OR REPLACE FUNCTION public.discovery_growth_bases(p_require_active boolean, p_known_families text[], p_now timestamp with time zone DEFAULT now())
 RETURNS TABLE(place_id uuid, elapsed_days double precision, growth_base double precision, kind text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with gated as (
    select p.id,
           lower(btrim(coalesce(p.city, ''))) as market,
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
  spans as (
    select g.id,
           count(*)::int as n,
           extract(epoch from (max(o.observed_at) - min(o.observed_at))) / 86400.0 as elapsed_days,
           (array_agg(o.review_count order by o.observed_at asc))[1] as earliest_count,
           (array_agg(o.review_count order by o.observed_at desc))[1] as latest_count
      from gated g
      join public.google_review_observations o
        on o.place_id = g.id
       and o.google_place_id = g.google_place_id
       and o.observed_at >= p_now - interval '90 days'
       and o.observed_at <= p_now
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

CREATE OR REPLACE FUNCTION public.premier_refill_check(p_place_id uuid, p_tier smallint, p_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_state public.place_state;
  v_level smallint;
  v_name text;
  v_queued interval;
  v_tail timestamptz;
  v_code text;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;

  select p.status, p.boost_tier, pp.name into v_state, v_level, v_name
    from public.places p
    left join public.places pp on pp.id = p.id
   where p.id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'),
         max(ends_at) filter (where tier >= p_tier)
    into v_queued, v_tail
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;

  v_code := case
    when v_state = 'archived' then 'archived'
    when v_state = 'paused' then 'unlisted'
    when v_queued + make_interval(days => p_days) > interval '366 days' then 'cap_reached'
  end;

  return jsonb_build_object(
    'result', case when v_code is null then 'ok' else 'refused' end,
    'level', coalesce(v_level, 0),
    'name', v_name,
    'already', coalesce(v_level, 0) >= p_tier,
    'until', greatest(coalesce(v_tail, now()), now()) + make_interval(days => p_days))
    || case when v_code is null then '{}'::jsonb else jsonb_build_object('code', v_code) end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_repick_family_keys(p_place uuid, p_before text[], p_after text[], p_run_id text, p_actor uuid, p_source text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_current text[];
  v_sources jsonb;
  v_state public.content_state;
begin
  if p_source is null or p_source not in ('repick-families', 'repick-families-agent') then
    raise exception 'admin_repick_family_keys: unknown source %', p_source using errcode = '22023';
  end if;
  if p_after is null or cardinality(p_after) = 0 then
    raise exception 'admin_repick_family_keys: after must be a non-empty list' using errcode = '22023';
  end if;
  if p_run_id is null or btrim(p_run_id) = '' then
    raise exception 'admin_repick_family_keys: run_id is required' using errcode = '22023';
  end if;

  select p.family_keys, e.enrichment_sources, p.content_status
    into v_current, v_sources, v_state
    from public.places p
    join public.place_enrichment e on e.place_id = p.id
   where p.id = p_place
     for update of p;
  if not found then
    return 'missing';
  end if;

  if jsonb_typeof(v_sources -> 'operator_fields') = 'array'
     and (v_sources -> 'operator_fields') ? 'family_keys' then
    return 'owned';
  end if;
  if v_state = 'generating' then
    return 'generating';
  end if;
  if v_current is distinct from p_before then
    return 'stale';
  end if;

  update public.places set family_keys = p_after where id = p_place;

  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values (
    'edit', 'succeeded', p_place, p_actor, p_source,
    jsonb_build_object('run_id', p_run_id, 'before', to_jsonb(p_before), 'after', to_jsonb(p_after))
  );

  return 'written';
end;
$function$;

CREATE OR REPLACE FUNCTION public.unstick_enriching_places(older_than interval DEFAULT '06:00:00'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_n integer;
begin
  update public.places p
     set content_status = case
           when e.enriched_at is not null then 'ready'::public.content_state
           else 'failed'::public.content_state
         end
    from public.places src
    left join public.place_enrichment e on e.place_id = src.id
   where p.id = src.id
     and p.content_status = 'generating'
     and p.updated_at < now() - older_than;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    raise log 'unstick_enriching_places: % place(s) left enriching longer than % were reset', v_n, older_than;
  end if;
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_scan_place(p_token_hash text, p_bill_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_consumer uuid;
  v_at uuid;
begin
  if p_token_hash is not null then
    select consumer_id, place_id into v_consumer, v_at from public.pay_guest_codes
     where ((token_hash = p_token_hash and expires_at > p_now)
        or (prev_token_hash = p_token_hash and prev_until > p_now))
       and closed_at is null;
  else
    select consumer_id, place_id into v_consumer, v_at from public.pay_bills
     where id = p_bill_id and created_at > p_now - interval '3 hours';
  end if;
  if v_consumer is null then
    return jsonb_build_object('ok', false, 'code', 'code_gone');
  end if;
  if v_at is null then
    return jsonb_build_object('ok', false, 'code', 'place_needed');
  end if;
  if not exists (select 1 from public.places where id = v_at and status = 'active') then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  return jsonb_build_object('ok', true, 'place_id', v_at);
end;
$function$;

CREATE OR REPLACE FUNCTION public.premier_add_days(p_place_id uuid, p_tier smallint, p_days integer, p_source text, p_by text, p_request_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_state public.place_state;
  v_queued interval;
  v_id uuid;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;
  if p_source is null or p_source not in ('admin', 'code', 'purchase') then
    raise exception 'premier_add_days: source must be admin, code or purchase, got %', p_source using errcode = 'P0001';
  end if;
  if p_request_id is null or p_request_id = '' then
    raise exception 'premier_add_days: request_id is required' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_place_id::text));

  if exists (select 1 from public.place_manual_premier
              where place_id = p_place_id and request_id = p_request_id) then
    return jsonb_build_object('result', 'ok', 'replayed', true) || public.premier_refill_ends(p_place_id);
  end if;

  select status into v_state from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;
  if v_state = 'archived' then
    return jsonb_build_object('result', 'refused', 'code', 'archived');
  end if;
  if v_state = 'paused' then
    return jsonb_build_object('result', 'refused', 'code', 'unlisted');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0')
    into v_queued
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;
  if v_queued + make_interval(days => p_days) > interval '366 days' then
    return jsonb_build_object('result', 'refused', 'code', 'cap_reached');
  end if;

  perform set_config('mesita.premier_batch', 'on', true);

  -- created_at is the grant order; clock time keeps two adds in one
  -- transaction in the order they were made.
  insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, granted_by, request_id, created_at)
  values (p_place_id, p_tier, now(), now(), p_source, p_by, p_request_id, clock_timestamp())
  returning id into v_id;

  perform public.premier_restack(p_place_id, v_id, make_interval(days => p_days));

  perform set_config('mesita.premier_batch', 'off', true);
  perform public.recompute_place_boost(p_place_id);

  return jsonb_build_object('result', 'ok', 'replayed', false) || public.premier_refill_ends(p_place_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.pulsing_off_disables_the_place()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.business_status in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY')
     and (tg_op = 'INSERT' or old.business_status is distinct from new.business_status)
     and new.status = 'active' then
    new.status := 'paused';
    new.state := 'paused'; -- the old name, until the next PR drops it
  end if;
  return new;
end;
$function$;
create trigger pulsing_off_disables_the_place before insert or update of business_state, business_status on public.places
  for each row execute function public.pulsing_off_disables_the_place();
