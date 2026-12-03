-- MESITA-5450 4c2: the SQL readers leave the place views, and the views lose
-- their write triggers. Every function below reads places and its 1:1 tables
-- by primary key (MESITA-5494 split them); bodies are otherwise unchanged.
-- family_keys keeps the profiles view's answer (stored, else ["undefined"])
-- through place_family_keys. The INSTEAD OF triggers existed only for the
-- 4b deploy window: no function writes a view since #5402, so `profiles` and
-- `place_profiles` end read-only (4d drops them).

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
     where p.state = 'active'
       and p.content_state = 'ready'
       and (not coalesce(p_require_active, false) or p.business_state = 'OPERATIONAL')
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
     where p.state = 'active'
       and p.content_state = 'ready'
       and (not coalesce(p_require_active, false) or p.business_state = 'OPERATIONAL')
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
   where p.state = 'active'
     and p.content_state = 'ready'
     and pen.embedding is not null
     and extensions.vector_dims(pen.embedding) = extensions.vector_dims(q.v)
     and (not coalesce(p_require_active, false) or p.business_state = 'OPERATIONAL')
     and (coalesce(p_min_similarity, 0) <= 0
          or 1 - (pen.embedding operator(extensions.<=>) q.v) >= p_min_similarity)
   order by pen.embedding operator(extensions.<=>) q.v asc,
            p.name asc,
            p.id asc
   limit greatest(1, least(coalesce(p_limit, 5), 100));
$function$;

CREATE OR REPLACE FUNCTION public.admin_credit_lines(p_livemode boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, upper(p.currency) as currency, p.created_at,
           pp.name as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           public.place_credit_limit(p.id, p_livemode) as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.places pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  sales as (
    select w.place_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.place_id
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'place_id', l.place_id, 'place_name', pl.name,
        'usd_cents', l.usd_cents, 'currency', l.currency, 'local_cents', l.local_cents,
        'fx_rate', l.fx_rate, 'fx_date', l.fx_date, 'fx_source', l.fx_source,
        'fee_min_bps', l.fee_min_bps, 'fee_max_bps', l.fee_max_bps, 'fee_bps', l.fee_bps,
        'terms_version', l.terms_version, 'status', l.status,
        'signed_at', l.signed_at, 'signed_by_email', l.signed_by_email,
        'decided_at', l.decided_at, 'decision_note', l.decision_note,
        'ended_at', l.ended_at, 'end_note', l.end_note,
        'place_currency', pl.currency, 'stripe_charging', pl.stripe_charging,
        'limit_cents', pl.limit_cents, 'outstanding_cents', pl.outstanding_cents,
        'place_created_at', pl.created_at,
        'sales_30d_cents', coalesce(s.sales_30d_cents, 0),
        'refunds_90d', coalesce(s.refunds_90d, 0),
        'disputes_90d', coalesce(s.disputes_90d, 0))
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      left join sales s on s.place_id = l.place_id), '[]'::jsonb));
$function$;

CREATE OR REPLACE FUNCTION public.bump_reservation_call_counter(pid uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  tz text;
  d date;
begin
  select nullif(btrim(pp.timezone), '') into tz from public.places pp where pp.id = pid;
  begin
    d := (now() at time zone coalesce(tz, 'America/Mexico_City'))::date;
  exception when invalid_parameter_value then
    d := (now() at time zone 'America/Mexico_City')::date;
  end;
  return public.bump_reservation_call_counter(pid, d);
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_bill_quote(p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_bill_cents integer, p_tip_cents integer, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line text;
  v_bps integer;
  r record;
  v_due integer;
  v_credit integer;
  v_back_bps integer := 0;
  v_back integer;
begin
  -- One line (MESITA-5124): every bill earns the place's one Cashback rate,
  -- the first here like every later one. The line keeps its stored name.
  v_line := 'returning';
  select * into r from public.place_cashback_rates(p_place_id);
  v_bps := greatest(coalesce(r.returning_bps, 0), 0);
  if exists (select 1 from public.place_settings s
                 where s.place_id = p_place_id and s.loyalty_cards) then
    v_back_bps := v_bps;
  end if;
  v_due := p_bill_cents;
  select least(coalesce(b.spendable_cents, 0), v_due) into v_credit
    from public.wallet_balance(p_consumer_id, p_place_id, lower(p_currency), p_livemode, p_now) b;
  v_credit := greatest(coalesce(v_credit, 0), 0);
  v_back := ((v_due - v_credit)::bigint * v_back_bps / 10000)::integer;
  return jsonb_build_object(
    'line', v_line,
    'credit_cents', v_credit, 'outside_bill_cents', v_due - v_credit,
    'tip_cents', p_tip_cents, 'outside_cents', v_due - v_credit + p_tip_cents,
    'cashback_bps', v_back_bps,
    'cashback_cents', least(v_back, public.visit_cashback_cap_cents()),
    'cashback_capped', v_back > public.visit_cashback_cap_cents());
end;
$function$;

CREATE OR REPLACE FUNCTION public.pay_tab_grant_cashback(p_tab_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t public.pay_tabs;
  v_earn integer;
  v_line text;
  v_bps integer;
  r record;
  v_amount integer;
begin
  select * into t from public.pay_tabs where id = p_tab_id;
  if not found or t.status <> 'paid' or t.consumer_id is null then
    return 0;
  end if;
  -- The part not paid with credit, never the tip.
  v_earn := coalesce(t.cash_bill_cents, 0) + coalesce(t.card_bill_cents, 0);
  if v_earn <= 0 then
    return 0;
  end if;
  -- New credit is born only where Loyalty Cards is On (the signed agreement);
  -- a rate the guest accepted was frozen with that answer in it (MESITA-4823).
  if t.cashback_bps is null and not exists (select 1 from public.place_settings s
                  where s.place_id = t.place_id and s.loyalty_cards) then
    return 0;
  end if;

  perform public.wallet_lock(t.consumer_id, t.place_id);

  if exists (select 1 from public.wallet_entries e where e.tab_id = t.id and e.kind = 'cashback') then
    return 0;
  end if;

  -- One line (MESITA-5124): every bill earns the place's one Cashback rate.
  v_line := 'returning';

  -- A frozen rate keeps the line and rate its guest accepted.
  if t.cashback_bps is not null then
    v_line := coalesce(t.cashback_line, v_line);
  end if;
  select * into r from public.place_cashback_rates(t.place_id);
  v_bps := case v_line when 'returning' then r.returning_bps else 0 end;
  v_bps := coalesce(t.cashback_bps, v_bps);
  if v_bps <= 0 then
    return 0;
  end if;
  -- The ceiling of one bill (MESITA-4831).
  v_amount := least((v_earn::bigint * v_bps / 10000)::integer, public.visit_cashback_cap_cents());
  if v_amount <= 0 then
    return 0;
  end if;

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, tab_id, livemode, available_at, reason)
  values (t.consumer_id, t.place_id, 'cashback', v_amount, lower(t.currency), t.id, t.livemode,
          coalesce(t.paid_at, p_now) + interval '1 hour', v_line);
  return v_amount;
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_credit_limit_tier(p_place_id uuid, p_livemode boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with facts as (
    select upper(p.currency) as currency,
           p.credit_limit_cents,
           d.limit_cents as default_cents,
           coalesce(s.loyalty_cards or s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000, false) as credits_on,
           exists (
             select 1 from public.place_payment_accounts a
              where a.place_id = p.id and a.charges_enabled
                and (p_livemode is null or a.livemode = p_livemode)
           ) as can_charge
      from public.places p
      left join public.place_settings s on s.place_id = p.id
      left join public.credit_limit_defaults d on d.currency = upper(p.currency)
     where p.id = p_place_id
  ),
  tiered as (
    select f.*,
           case
             when f.currency is distinct from 'MXN' then 'default'
             when not f.credits_on then 'none'
             when not f.can_charge then 'credits'
             else 'stripe'
           end as tier
      from facts f
  )
  select jsonb_build_object(
    'limit_cents', case t.tier
                     when 'default' then t.default_cents
                     when 'none'    then 0::bigint
                     when 'credits' then 1000000::bigint   -- MX$10,000
                     else                5000000::bigint   -- MX$50,000
                   end,
    'currency', t.currency,
    'tier', t.tier,
    'next', case t.tier
              when 'none' then jsonb_build_object(
                'step', 'credits',
                'limit_cents', case when t.can_charge then 5000000::bigint else 1000000::bigint end)
              when 'credits' then jsonb_build_object('step', 'stripe', 'limit_cents', 5000000::bigint)
              else null
            end)
    from tiered t;
$function$;

CREATE OR REPLACE FUNCTION public.place_country(p_place_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select upper(c ->> 'shortText')
    from public.place_google pp,
         jsonb_array_elements(coalesce(pp.google_address -> 'addressComponents', '[]'::jsonb)) c
   where pp.place_id = p_place_id and c -> 'types' ? 'country'
   limit 1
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

  select p.state, p.boost_tier, pp.name into v_state, v_level, v_name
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

CREATE OR REPLACE FUNCTION public.wallet_notify_ready_credit(p_livemode boolean, p_now timestamp with time zone DEFAULT now(), p_window interval DEFAULT '1 day'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_count integer;
begin
  with ready as (
    select e.consumer_id, e.place_id, e.currency, e.available_at,
           sum(e.amount_cents)::integer as amount_cents
      from public.wallet_entries e
     where e.livemode = p_livemode
       and e.consumer_id is not null
       and e.amount_cents > 0
       and e.available_at <= p_now
       and e.available_at > p_now - p_window
       and e.available_at > e.created_at + interval '1 minute'
     group by e.consumer_id, e.place_id, e.currency, e.available_at
  ),
  sized as (
    select r.*,
           least(r.amount_cents, (
             select coalesce(sum(b.amount_cents), 0)::integer
               from public.wallet_entries b
              where b.consumer_id = r.consumer_id
                and b.place_id = r.place_id
                and b.currency = r.currency
                and b.livemode = p_livemode
                and b.available_at <= p_now)) as shown_cents
      from ready r
  ),
  ins as (
    insert into public.consumer_notifications (consumer_id, kind, payload)
    select s.consumer_id, 'credit_ready',
           jsonb_strip_nulls(jsonb_build_object(
             'key', concat_ws('|', s.consumer_id, s.place_id, s.currency,
                              case when p_livemode then 'live' else 'test' end,
                              extract(epoch from s.available_at)::bigint),
             'place_id', s.place_id,
             'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
             'place_photo_url', nullif(pp.photos[1], ''),
             'amount_cents', s.shown_cents,
             'currency', s.currency,
             'ready_at', s.available_at))
      from sized s
      join public.consumers c on c.id = s.consumer_id
      left join public.places pp on pp.id = s.place_id
     where s.shown_cents > 0
    on conflict ((payload ->> 'key')) where kind = 'credit_ready' do nothing
    returning 1
  )
  select count(*)::integer into v_count from ins;
  return v_count;
end;
$function$;

-- ━━━ The views end read-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

drop trigger profiles_insert_trg on public.profiles;
drop trigger profiles_update_trg on public.profiles;
drop trigger place_profiles_insert_trg on public.place_profiles;
drop trigger place_profiles_update_trg on public.place_profiles;
drop trigger place_profiles_delete_trg on public.place_profiles;

drop function public.profiles_insert();
drop function public.profiles_update();
drop function public.place_profiles_view_insert();
drop function public.place_profiles_view_update();
drop function public.place_profiles_view_delete();
drop function public.place_view_write(uuid, jsonb, jsonb);
drop function public.place_view_diff(jsonb, jsonb);
