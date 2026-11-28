-- MESITA-5134 — OFFERS: ONE PACKAGE FOR EVERY PLACE (Pato, 2026-11-28: "only
-- one package fits all"; "Small: 100 · Medium: 1,000 · Big: 10,000", "10% 15%
-- 50%", "okey"). Cashback 5 %; Welcome (the guest's first Small at a place)
-- +50 %; Small +10 %; Medium +15 %; Big +50 %. The numbers live once, in the
-- cashback_defaults row, which Admin › Offers edits for every place at once;
-- a place's own columns are parked, not dropped. EACH OFFER IS ITS OWN
-- SWITCH (Pato's spec change, same day): Cashback (loyalty_cards) and each of
-- the four vouchers, On/Off per place; each needs the credits agreement and
-- Stripe charging; prepayments is derived (On while any voucher is).
--
-- In order:
--   a. Cleanup: where no Stripe account charges (either mode), every offer
--      off (Cashback and the four vouchers).
--   b. prepayments follows the vouchers (On exactly while one is). Vouchers
--      no longer need Cashback: the two CHECKs that tied them to
--      loyalty_cards go; the agreement guard covers each voucher switch; the
--      Credits Limit's tier counts a place with any offer on.
--   c. Drop every value CHECK on the rate and bonus columns of both tables,
--      returning_top_check included (they refuse Welcome 5000, Medium 1500).
--   d. The five numbers on the defaults row and on every place row (so an
--      old reader agrees on the day of the merge); an Off cashback becomes
--      5 %: loyalty_cards is the only off now. Column defaults follow.
--   e. Range and ladder CHECKs on the defaults row, equal to the credits
--      agreement v2's ceilings (each bonus 0..+50 %, cashback 1..10 %) plus
--      cashback below Small's bonus, Welcome ≥ Small, Small ≤ Medium ≤ Big.
--      Wide CHECKs (0..100 %) on the parked place columns.
--   f. place_cashback_rates reads the defaults row for every place (the
--      voucher bonus reader is _shared/cashback.ts, which reads the same row).
--   g. place_payment_settings_stripe_guard covers loyalty_cards too (both
--      branches and the `update of` list; the vouchers it already covered),
--      the either-mode rule and the `needs_stripe:` prefix kept.
--   h/m. catalog_rank_lanes: offer points from the defaults row: each voucher
--      the place sells, plus cashback only where loyalty_cards is on. Ties in
--      each lane already break by distance, then place id (20261127090000).
--   i. The Credits Limit counts money in flight: wallet_place_outstanding
--      adds the credit of wallet_purchases still being paid (opening or open,
--      created in the last 30 minutes), and wallet_open_purchase checks the
--      limit and writes a basket's rows under ONE per-place advisory lock, so
--      two buys at once cannot both pass. An index for the outstanding sum.
--   k. cashback_defaults_history: an AFTER UPDATE trigger writes the old row,
--      the new row, who and when (RLS on, no policy, no client grants).
--   l. Abandoned purchases: NO NEW SWEEP. The settle-wallet pg_cron job (every
--      5 minutes, supabase-cron-settle-wallet → _shared/settle-cron.ts)
--      already fails an `opening` row after 10 minutes (OPENING_STALE_MS) and
--      cancels a saved-card or express PaymentIntent left unfinished after 10
--      minutes (PURCHASE_PI_TTL_MS), releasing its rows to failed; so an
--      abandoned Welcome is buyable again within ~15 minutes, under the plan's
--      30. pg_cron cannot call Stripe, and expiring a row in SQL alone would
--      leave a live PaymentIntent the guest could still finish.
--   Parked place columns get a COMMENT; the credits agreement v2 re-sign is
--   one SECURITY DEFINER call, loyalty_cards_contract_resign, which keeps
--   the place's offer switches.
--
-- Purchases already made keep their stored price and bonus.
--
-- Rollback: restore the two vouchers-need-loyalty_cards CHECKs
-- (20261123080000, 20261110020000) and 20261117220000's agreement guard and
-- 20261123140000's place_credit_limit_tier; drop wallet_open_purchase, loyalty_cards_contract_resign,
-- cashback_defaults_history and its trigger; restore 20261128050000's
-- place_cashback_rates and catalog_rank_lanes, 20261109105400's
-- wallet_place_outstanding, 20261123080000's stripe guard and
-- loyalty_cards_contracts_end; the old picks' CHECKs (welcome/big 3000·6000,
-- small 1000·2000, medium 2000·4000, returning 0·500·1000, returning_top).

-- ── a. Cleanup: no Stripe charging, no offers ───────────────────────────────
update public.place_payment_settings s
   set loyalty_cards = false, prepayments = false,
       voucher_welcome = false, voucher_200 = false, voucher_1000 = false, voucher_5000 = false,
       updated_at = now()
 where (s.loyalty_cards or s.prepayments or s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000)
   and not exists (select 1 from public.place_payment_accounts a
                    where a.place_id = s.place_id and a.charges_enabled);

-- ── b. Each offer its own switch; prepayments follows the vouchers ──────────
alter table public.place_payment_settings
  drop constraint if exists place_payment_settings_prepay_needs_loyalty_cards,
  drop constraint if exists place_payment_settings_prepayments_needs_loyalty_cards;

-- Safe under the Stripe guard: after (a) a voucher is on only where an
-- account charges, and prepayments turns on only where a voucher is.
update public.place_payment_settings s
   set prepayments = (s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000),
       updated_at = now()
 where s.prepayments is distinct from (s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000);

-- The agreement guard: Cashback and each voucher turn on only with a live
-- agreement (any version; the door asks for the current one).
create or replace function public.place_payment_settings_loyalty_cards_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  turning_on boolean;
begin
  -- Checked only on the turn to On: an unrelated update never re-checks.
  if tg_op = 'INSERT' then
    turning_on := new.loyalty_cards or new.voucher_welcome or new.voucher_200 or new.voucher_1000 or new.voucher_5000;
  else
    turning_on := (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_welcome and not old.voucher_welcome)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000);
  end if;
  if turning_on and not exists (
    select 1 from public.loyalty_cards_contracts c
     where c.place_id = new.place_id and c.ended_at is null
  ) then
    raise exception 'loyalty_cards_unsigned: Offers need a signed credits agreement'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
drop trigger if exists place_payment_settings_loyalty_cards_guard on public.place_payment_settings;
create trigger place_payment_settings_loyalty_cards_guard
  before insert or update of loyalty_cards, voucher_welcome, voucher_200, voucher_1000, voucher_5000
  on public.place_payment_settings
  for each row execute function public.place_payment_settings_loyalty_cards_guard();

-- The Credits Limit's tier: a place with any offer on earns it (vouchers no
-- longer need Cashback). The body is 20261123140000's with credits_on widened.
create or replace function public.place_credit_limit_tier(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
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
      left join public.place_payment_settings s on s.place_id = p.id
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

comment on column public.place_payment_settings.loyalty_cards is
  'MESITA-5134: the Cashback switch (5 % back on the bill, the package''s rate). On only with a live credits agreement and a charging Stripe account. Off stops new cashback; credit guests hold stays spendable. Each voucher is its own switch.';
comment on column public.place_payment_settings.prepayments is
  'MESITA-5134: derived: On exactly while one of voucher_welcome, voucher_200, voucher_1000, voucher_5000 is (business-web-set-payment writes it in the same update).';

-- ── c. The old value CHECKs go ──────────────────────────────────────────────
do $drop$
declare r record;
begin
  for r in
    select c.conrelid::regclass::text as tbl, c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid in ('public.cashback_defaults'::regclass, 'public.place_cashback_settings'::regclass)
       and pg_get_constraintdef(c.oid) ~ '\m(returning_bps|small_bonus_bps|medium_bonus_bps|big_bonus_bps|welcome_bonus_bps)\M'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $drop$;

-- ── d. The five numbers, everywhere ─────────────────────────────────────────
insert into public.cashback_defaults (id) values (true) on conflict (id) do nothing;
update public.cashback_defaults
   set returning_bps = 500, welcome_bonus_bps = 5000, small_bonus_bps = 1000,
       medium_bonus_bps = 1500, big_bonus_bps = 5000,
       updated_at = now(), updated_by = 'MESITA-5134'
 where id;
update public.place_cashback_settings
   set returning_bps = 500, welcome_bonus_bps = 5000, small_bonus_bps = 1000,
       medium_bonus_bps = 1500, big_bonus_bps = 5000;

alter table public.cashback_defaults
  alter column returning_bps set default 500,
  alter column welcome_bonus_bps set default 5000,
  alter column small_bonus_bps set default 1000,
  alter column medium_bonus_bps set default 1500,
  alter column big_bonus_bps set default 5000;
alter table public.place_cashback_settings
  alter column returning_bps set default 500,
  alter column welcome_bonus_bps set default 5000,
  alter column small_bonus_bps set default 1000,
  alter column medium_bonus_bps set default 1500,
  alter column big_bonus_bps set default 5000;

-- ── e. Ceilings and the ladder on the package; wide CHECKs on the parked ───
alter table public.cashback_defaults
  add constraint cashback_defaults_cashback_range_check
    check (returning_bps between 100 and 1000),
  add constraint cashback_defaults_bonus_range_check
    check (welcome_bonus_bps between 0 and 5000 and small_bonus_bps between 0 and 5000
       and medium_bonus_bps between 0 and 5000 and big_bonus_bps between 0 and 5000),
  add constraint cashback_defaults_ladder_check
    check (returning_bps < small_bonus_bps and welcome_bonus_bps >= small_bonus_bps
       and small_bonus_bps <= medium_bonus_bps and medium_bonus_bps <= big_bonus_bps);
alter table public.place_cashback_settings
  add constraint place_cashback_settings_parked_range_check
    check (returning_bps between 0 and 10000 and welcome_bonus_bps between 0 and 10000
       and small_bonus_bps between 0 and 10000 and medium_bonus_bps between 0 and 10000
       and big_bonus_bps between 0 and 10000);

comment on table public.cashback_defaults is
  'MESITA-5134: THE PACKAGE every place gives, one row (id = true): cashback (returning_bps) and the four voucher bonuses, in basis points. Edited from Admin › Offers (admin-web-save-cashback-defaults) for every place at once; every reader reads it (place_cashback_rates, catalog_rank_lanes, _shared/cashback.ts). CHECKs: the credits agreement v2 ceilings and the ladder. Each update is logged to cashback_defaults_history. Service role only.';
comment on column public.place_cashback_settings.returning_bps is
  'Parked: not read since MESITA-5134 (one package: cashback_defaults). Set to the package on the day of the merge.';
comment on column public.place_cashback_settings.welcome_bonus_bps is
  'Parked: not read since MESITA-5134 (one package: cashback_defaults). Set to the package on the day of the merge.';
comment on column public.place_cashback_settings.small_bonus_bps is
  'Parked: not read since MESITA-5134 (one package: cashback_defaults). Set to the package on the day of the merge.';
comment on column public.place_cashback_settings.medium_bonus_bps is
  'Parked: not read since MESITA-5134 (one package: cashback_defaults). Set to the package on the day of the merge.';
comment on column public.place_cashback_settings.big_bonus_bps is
  'Parked: not read since MESITA-5134 (one package: cashback_defaults). Set to the package on the day of the merge.';

-- ── f. The rate reader: the package for every place ─────────────────────────
CREATE OR REPLACE FUNCTION public.place_cashback_rates(p_place_id uuid)
 RETURNS TABLE(welcome_bps integer, returning_bps integer, returning_vip_bps integer, welcome_vip_bps integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 0, coalesce(d.returning_bps, 500), 0, 0
    from (select 1) one
    left join public.cashback_defaults d on d.id;
$function$
;
comment on function public.place_cashback_rates(uuid) is
  'MESITA-5134: the cashback rate that binds a place now: the package (cashback_defaults), else 5 %. p_place_id is kept so per-place numbers can come back. Welcome and the VIP lines read 0. Internal.';

-- ── g. The Stripe guard covers Cashback too ─────────────────────────────────
create or replace function public.place_payment_settings_stripe_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  turning_on boolean;
begin
  if tg_op = 'INSERT' then
    turning_on := new.pay_cards or new.prepayments or new.loyalty_cards
               or new.voucher_200 or new.voucher_1000 or new.voucher_5000
               or new.voucher_welcome or new.voucher_vip;
  else
    turning_on := (new.pay_cards and not old.pay_cards)
               or (new.prepayments and not old.prepayments)
               or (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000)
               or (new.voucher_welcome and not old.voucher_welcome)
               or (new.voucher_vip and not old.voucher_vip);
  end if;
  if turning_on and not exists (
    select 1 from public.place_payment_accounts a
     where a.place_id = new.place_id and a.charges_enabled
  ) then
    raise exception 'needs_stripe: Offers, Mesita Payments and Mesita Prepayments need a Stripe account that takes cards'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

drop trigger if exists place_payment_settings_stripe_guard on public.place_payment_settings;
create trigger place_payment_settings_stripe_guard
  before insert or update of pay_cards, prepayments, loyalty_cards, voucher_200, voucher_1000, voucher_5000, voucher_welcome, voucher_vip
  on public.place_payment_settings
  for each row execute function public.place_payment_settings_stripe_guard();

-- ── h/m. The ranking's offer points: on or off ──────────────────────────────
create or replace function public.catalog_rank_lanes(
  p_lat double precision,
  p_lng double precision,
  p_organic_half_km double precision,
  p_organic_distance_exp double precision,
  p_organic_stars_exp double precision,
  p_organic_google_exp double precision,
  p_organic_premier_exp double precision,
  p_ad_half_km double precision,
  p_ad_distance_exp double precision,
  p_ad_stars_exp double precision,
  p_ad_google_exp double precision,
  p_ad_premier_exp double precision,
  p_premier_1 double precision,
  p_premier_2 double precision,
  p_families text[],
  p_known_families text[],
  p_require_active boolean,
  p_organic_fsq_factor double precision default 1,
  p_organic_fsq_exp double precision default 20,
  p_ad_fsq_factor double precision default 1,
  p_ad_fsq_exp double precision default 20,
  p_organic_offers_exp double precision default 0,
  p_ad_offers_exp double precision default 0
)
 returns jsonb
 language sql
 stable
 security invoker
 set search_path to 'public'
as $function$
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
  pkg as (
    select coalesce(d.small_bonus_bps, 1000) as small_bps,
           coalesce(d.medium_bonus_bps, 1500) as medium_bps,
           coalesce(d.big_bonus_bps, 5000) as big_bps,
           coalesce(d.welcome_bonus_bps, 5000) as welcome_bps,
           coalesce(d.returning_bps, 500) as cashback_bps
      from (select 1) one
      left join public.cashback_defaults d on d.id
  ),
  gated as (
    select p.id,
           p.lat::double precision as lat,
           p.lng::double precision as lng,
           p.google_stars_overall::double precision as stars,
           p.google_review_count::double precision as reviews,
           coalesce(p.boost_tier, 0) as tier,
           coalesce(p.family_keys, '{}'::text[]) as family_keys,
           p.foursquare_popularity::double precision as fsq,
           coalesce((
             select (
               case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_200, false) then k.small_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_1000, false) then k.medium_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_5000, false) then k.big_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_welcome, false) then k.welcome_bps else 0 end
               + case when coalesce(ps.loyalty_cards, false) then k.cashback_bps else 0 end
             )::double precision / 100
               from public.place_payment_settings ps
               cross join pkg k
              where ps.place_id = p.id
           ), 0) as offer_points
      from public.profiles p
     where p.state = 'active'
       and p.content_state = 'ready'
       and (not coalesce(p_require_active, false) or p.business_state = 'OPERATIONAL')
       and (coalesce(cardinality(p_families), 0) = 0 or p.family_keys && p_families)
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
              end) as final
      from scored x
  ),
  inorganic as (
    select x.id,
           x.km,
           x.prox_ad * x.pop_ad * power(x.factor, coalesce(p_ad_premier_exp, 0))
           * (case
                when coalesce(p_ad_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, p_ad_offers_exp)
              end) as final
      from scored x
     where x.tier in (1, 2)
  )
  select jsonb_build_object(
    'read', (select count(*) from gated),
    'ids', coalesce(
      (select jsonb_agg(o.id order by o.final desc nulls last, o.km asc nulls last, o.id::text collate "C" asc)
         from organic o),
      '[]'::jsonb),
    'premier', coalesce(
      (select jsonb_agg(i.id order by i.final desc nulls last, i.km asc nulls last, i.id::text collate "C" asc)
         from inorganic i),
      '[]'::jsonb),
    'inorganic_total', (select count(*) from inorganic)
  );
$function$;

-- ── i. The Credits Limit counts money in flight, under one lock ─────────────
create index if not exists wallet_entries_place_currency_livemode_idx
  on public.wallet_entries (place_id, currency, livemode);

create or replace function public.wallet_place_outstanding(p_place_id uuid, p_currency text, p_livemode boolean)
 returns integer
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select (
    coalesce((select sum(amount_cents) from public.wallet_entries
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode), 0)
    + coalesce((select sum(amount_cents) from public.wallet_gifts
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode
                 and status = 'open'), 0)
    -- MESITA-5134: credit still being paid (price and bonus), so two buys at
    -- once both count. A row older than 30 minutes is the settle cron's.
    + coalesce((select sum(amount_cents + coalesce(bonus_cents, 0)) from public.wallet_purchases
               where place_id = p_place_id and currency = lower(p_currency) and livemode = p_livemode
                 and status in ('opening', 'open')
                 and created_at > now() - interval '30 minutes'), 0)
  )::integer;
$function$;
comment on function public.wallet_place_outstanding(uuid, text, boolean) is
  'MESITA-3947/5134: the credit a place owes in one currency and universe: every ledger entry, open gifts, and (MESITA-5134) the price and bonus of its wallet_purchases still being paid (opening or open, created in the last 30 minutes). Read by the voucher buy (with wallet_open_purchase), the settlement re-check and Business › Offers. Service role only.';

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_credit bigint;
  v_outstanding bigint;
  v_lead uuid;
  v_stage text := 'lead';
  r jsonb;
begin
  -- One buy at a time per place: the check and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', (p_lead ->> 'livemode')::boolean);
  if p_limit_cents is null or v_outstanding + v_credit > p_limit_cents then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', (p_lead ->> 'livemode')::boolean, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with')
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with');
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. On the lead it is
    -- the request_id (or Welcome's once index): the caller resumes; on a
    -- follower, Welcome bought meanwhile.
    return jsonb_build_object('ok', false, 'code', case when v_stage = 'lead' then 'duplicate' else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
revoke all on function public.wallet_open_purchase(jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.wallet_open_purchase(jsonb, jsonb, bigint) to service_role;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5134: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within p_limit_cents; under a per-place advisory lock, so two buys cannot both pass. Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';

-- ── k. Package history ──────────────────────────────────────────────────────
create table if not exists public.cashback_defaults_history (
  id         bigint generated always as identity primary key,
  old_row    jsonb not null,
  new_row    jsonb not null,
  changed_by text,
  changed_at timestamptz not null default now()
);
alter table public.cashback_defaults_history enable row level security;
revoke all on table public.cashback_defaults_history from public, anon, authenticated;
comment on table public.cashback_defaults_history is
  'MESITA-5134: every save of the package (cashback_defaults): the row before and after, who (updated_by) and when. Written only by the cashback_defaults_log trigger, in the save''s own statement; it is also the undo. RLS on, no policy: Edge Functions only.';
insert into public.admin_reset_preserve (table_name, reason) values
  ('cashback_defaults_history', 'MESITA-5134: the package''s save history is configuration history, kept with cashback_defaults.')
on conflict (table_name) do nothing;

create or replace function public.cashback_defaults_log()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if to_jsonb(old) is distinct from to_jsonb(new) then
    insert into public.cashback_defaults_history (old_row, new_row, changed_by)
    values (to_jsonb(old), to_jsonb(new), new.updated_by);
  end if;
  return null;
end;
$function$;
revoke all on function public.cashback_defaults_log() from public, anon, authenticated;

drop trigger if exists cashback_defaults_log on public.cashback_defaults;
create trigger cashback_defaults_log
  after update on public.cashback_defaults
  for each row execute function public.cashback_defaults_log();

-- ── The credits agreement v2: re-sign keeps the switches ────────────────────
-- Ending a live agreement switches offers off (loyalty_cards_contracts_end);
-- a re-sign ends one and starts the next in the same call, so it marks the
-- transaction and the trigger leaves the switches alone. The body is
-- 20261123080000's with that one test added.
create or replace function public.loyalty_cards_contracts_end()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.ended_at is not null and old.ended_at is null
     and coalesce(current_setting('mesita.contract_resign', true), '') <> 'on' then
    update public.place_payment_settings
       set loyalty_cards = false,
           prepayments = false,
           voucher_200 = false, voucher_1000 = false, voucher_5000 = false,
           voucher_welcome = false, voucher_vip = false,
           updated_at = now()
     where place_id = new.place_id;
  end if;
  return new;
end;
$function$;

create or replace function public.loyalty_cards_contract_resign(
  p_place_id uuid,
  p_currency text,
  p_signed_by uuid,
  p_signed_by_email text,
  p_signer_role text,
  p_terms_version text,
  p_text_sha256 text,
  p_ip text,
  p_user_agent text
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid;
begin
  perform set_config('mesita.contract_resign', 'on', true);
  update public.loyalty_cards_contracts
     set ended_at = now(), ended_by = p_signed_by, end_reason = 'resigned:' || p_terms_version
   where place_id = p_place_id and ended_at is null and terms_version <> p_terms_version;
  insert into public.loyalty_cards_contracts (place_id, currency, signed_by, signed_by_email, signer_role,
                                              terms_version, text_sha256, ip, user_agent)
  values (p_place_id, p_currency, p_signed_by, p_signed_by_email, p_signer_role,
          p_terms_version, p_text_sha256, p_ip, p_user_agent)
  returning id into v_id;
  perform set_config('mesita.contract_resign', 'off', true);
  return v_id;
end;
$function$;
revoke all on function public.loyalty_cards_contract_resign(uuid, text, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.loyalty_cards_contract_resign(uuid, text, uuid, text, text, text, text, text, text) to service_role;
comment on function public.loyalty_cards_contract_resign(uuid, text, uuid, text, text, text, text, text, text) is
  'MESITA-5134: the credits agreement re-sign in one statement: ends the place''s live agreement at an older version and inserts the new version''s row, keeping the place''s offer switches as they were (loyalty_cards_contracts_end skips the switch-off inside this call). A live row already at p_terms_version raises 23505 (the one-live index). Called by business-web-sign-loyalty-cards-contract. Service role only.';

-- ── Post-flight ─────────────────────────────────────────────────────────────
do $check$
begin
  if exists (select 1 from public.cashback_defaults
              where (returning_bps, welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps)
                    is distinct from (500, 5000, 1000, 1500, 5000)) then
    raise exception 'the package did not land on cashback_defaults';
  end if;
  if exists (select 1 from public.place_payment_settings s
              where s.prepayments is distinct from (s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000)) then
    raise exception 'prepayments does not follow the vouchers';
  end if;
  if exists (select 1 from public.place_payment_settings s
              where (s.loyalty_cards or s.voucher_welcome or s.voucher_200 or s.voucher_1000 or s.voucher_5000)
                and not exists (select 1 from public.place_payment_accounts a where a.place_id = s.place_id and a.charges_enabled)) then
    raise exception 'an offer is on where no Stripe account charges';
  end if;
end $check$;
