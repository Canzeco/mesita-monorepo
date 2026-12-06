-- MESITA-6195 (Super Audit P3-db-security-7, P3-db-integrity-20, -21, -18,
-- -13 / P3-db-security-18) — dead schema goes, and the log tables stop
-- growing without bound.
--
--   1. consumers: signed-in guests could read every column of their own row
--      (internal ones too) and no app uses the grant: clients reach a guest
--      only through Edge Functions. SELECT is revoked from authenticated and
--      anon, and consumers_select_self goes. RLS stays on with no policy,
--      the EF-only lockdown (supabase/CLAUDE.md).
--   2. place_cashback_settings: the per-place columns are parked since
--      MESITA-5134 (every reader reads cashback_defaults, the package) and
--      still allowed any value up to 100 %. welcome_bps (only ever 0), the
--      four bonus columns, returning_bps and place_cashback_settings_
--      parked_range_check are dropped. Nothing reads or writes them: no SQL
--      function names the table, and no Edge Function selects it.
--      cashback_defaults.welcome_bps stays: _shared/wallet/cashback.ts still
--      selects it, and a column leaves only after its last reader does.
--   3. place_credit_limit_tier(uuid, boolean) has no caller: dropped. The
--      comment in catalog_rank_lanes that pointed at it says what is true.
--      The function body is otherwise the one 20261222153100 wrote.
--   4. One nightly pg_cron job, prune-logs (04:40 UTC), runs
--      internal.prune_logs(): rate-limit and log rows older than a window
--      set per table are deleted:
--        place_create_ip_hits, place_charge_tries      7 days
--        place_verification_sends, reservation_call_counters  30 days
--        place_open_events, place_enrichment_events,
--        consumer_analytics_events, wallet_reconcile_runs     180 days
--        admin_operator_events (Activity > Logs)               365 days
--      place_events (Business Views' history) and share_opens (the
--      one-row-per-browser dedup of share counts) are NOT pruned: deleting
--      them would change numbers an owner reads or let a browser count twice.
--
-- Additive except the drops, each of which names nothing a live reader uses.
-- Idempotent: if exists / create or replace / unschedule-then-schedule.
-- Rollback: re-add the dropped columns with their old defaults and checks
-- (nothing held a value but the defaults: place_cashback_settings has no
-- rows), re-create the policy and the grant, and unschedule prune-logs.

-- ── 1. consumers: no client read ────────────────────────────────────────────
drop policy if exists "consumers_select_self" on public.consumers;
revoke select on table public.consumers from authenticated, anon;

-- ── 2. The parked per-place cashback columns ───────────────────────────────
alter table public.place_cashback_settings
  drop constraint if exists place_cashback_settings_parked_range_check,
  drop constraint if exists place_cashback_settings_welcome_bps_check;
alter table public.place_cashback_settings
  drop column if exists welcome_bps,
  drop column if exists returning_bps,
  drop column if exists welcome_bonus_bps,
  drop column if exists small_bonus_bps,
  drop column if exists medium_bonus_bps,
  drop column if exists big_bonus_bps;

-- ── 3. An unused function, and the comment that named it ───────────────────
drop function if exists public.place_credit_limit_tier(uuid, boolean);

create or replace function public.catalog_rank_lanes(
  p_lat double precision,
  p_lng double precision,
  p_families text[],
  p_known_families text[],
  p_require_active boolean,
  p_config jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 0);
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_offers_exp double precision := coalesce((p_config #>> '{organic,offersExp}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 0);
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_offers_exp double precision := coalesce((p_config #>> '{ad,offersExp}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
  v_premier_1 double precision := (p_config ->> 'premier1')::double precision;
  v_premier_2 double precision := (p_config ->> 'premier2')::double precision;
begin
  return (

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
           -- MESITA-5647: the vouchers the place sells, none while Mesita
           -- switched them off (place_vouchers_on).
           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      public.place_vouchers_on(ps.admin_vouchers_off, ps.voucher_welcome,
                                               ps.voucher_200, ps.voucher_1000, ps.voucher_5000)
                    else 0 end::double precision
               from public.place_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,
           -- Timing (MESITA-5421): Rush now, six periods from this hour, read
           -- only when a lane's exponent is above 0. Null = no hours = closed (MESITA-5318).
           case
             when greatest(coalesce(v_organic_timing_exp, 0), coalesce(v_ad_timing_exp, 0)) > 0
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
           (case g.tier when 2 then v_premier_2 when 1 then v_premier_1 else 1 end)::double precision as factor
      from gated g
     where g.family_keys && coalesce(p_known_families, '{}'::text[])
  ),
  parts as (
    select m.*,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_organic_half_km is null or v_organic_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_organic_half_km, v_organic_distance_exp))
            end) as prox_organic,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_ad_half_km is null or v_ad_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_ad_half_km, v_ad_distance_exp))
            end) as prox_ad,
           public.discovery_growth_weight(gr.elapsed_days, (select cap from cap), gr.kind) as w,
           case
             when m.stars is null or m.reviews is null or m.reviews <= 0 then 0::double precision
             else greatest(0::double precision, m.stars) * m.reviews
           end as established,
           coalesce(gr.growth_base, 0::double precision) as growth_base,
           case
             when m.stars is null then null::double precision
             else least(5::double precision, greatest(0::double precision, m.stars))
           end as stars_clamped
      from measured m
      left join growth gr on gr.place_id = m.id
  ),
  scored as (
    select p.*,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, v_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_organic_fsq_factor, v_organic_fsq_exp)
                   * (case
                        when v_organic_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_organic_stars_exp)
                      end)
            end) as pop_organic,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, v_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)
                   * (case
                        when v_ad_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_ad_stars_exp)
                      end)
            end) as pop_ad
      from parts p
  ),
  organic as (
    select x.id,
           x.km,
           x.prox_organic * x.pop_organic * power(x.factor, coalesce(v_organic_premier_exp, 0))
           * (case
                when coalesce(v_organic_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_organic_offers_exp)
              end)
           * (case
                when coalesce(v_organic_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), v_organic_timing_exp)
              end) as final
      from scored x
  ),
  inorganic as (
    select x.id,
           x.km,
           x.tier,
           x.prox_ad * x.pop_ad * power(x.factor, coalesce(v_ad_premier_exp, 0))
           * (case
                when coalesce(v_ad_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_ad_offers_exp)
              end)
           * (case
                when coalesce(v_ad_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), v_ad_timing_exp)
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
  )
  );
end;
$function$;

-- ── 4. Retention ───────────────────────────────────────────────────────────
create or replace function internal.prune_logs()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_n bigint;
  v_out jsonb := '{}'::jsonb;
begin
  delete from public.place_create_ip_hits where hour < now() - interval '7 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_create_ip_hits', v_n);

  delete from public.place_charge_tries where tried_at < now() - interval '7 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_charge_tries', v_n);

  delete from public.place_verification_sends where sent_at < now() - interval '30 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_verification_sends', v_n);

  delete from public.reservation_call_counters where day < (now() - interval '30 days')::date;
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('reservation_call_counters', v_n);

  delete from public.place_open_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_open_events', v_n);

  delete from public.place_enrichment_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('place_enrichment_events', v_n);

  delete from public.consumer_analytics_events where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('consumer_analytics_events', v_n);

  delete from public.wallet_reconcile_runs where ran_at < now() - interval '180 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('wallet_reconcile_runs', v_n);

  delete from public.admin_operator_events where created_at < now() - interval '365 days';
  get diagnostics v_n = row_count; v_out := v_out || jsonb_build_object('admin_operator_events', v_n);

  return v_out;
end;
$function$;
revoke all on function internal.prune_logs() from public, anon, authenticated;
comment on function internal.prune_logs() is
  'MESITA-6195: deletes rate-limit and log rows past a window set per table (ip hits and charge tries 7 days; verification sends and reservation call counters 30; open, enrichment, analytics and reconcile events 180; admin operator events 365) and answers the count per table. Run nightly by the prune-logs pg_cron job. place_events and share_opens are kept on purpose.';

select cron.unschedule('prune-logs')
where exists (select 1 from cron.job where jobname = 'prune-logs');

select cron.schedule(
  'prune-logs',
  '40 4 * * *',
  $$select internal.prune_logs()$$
);
