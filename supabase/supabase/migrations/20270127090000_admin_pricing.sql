-- MESITA-6354 — Admin › Pricing: one page where Pato sets every price on the
-- platform by hand (Pato, 2026-12-08).
--
-- 1. VOUCHER PRICES ARE TYPED, NOT MULTIPLIED. cashback_defaults gains
--    voucher_prices_cents: per selling currency (mxn, usd, cad) the price of
--    Small, Medium and Big in hundredths ({"mxn": {"voucher_200": 10000,
--    "voucher_1000": 100000, "voucher_5000": 1000000}, ...}). Backfilled
--    from today's base × multiplier, so no live price moves. The base and the
--    four multipliers stay (unread from this deploy on) until a
--    contract-drops migration.
-- 2. THE FEE IS 5 %, LOCKED. voucher_fee_bps, _min_bps and _max_bps are set
--    to 500 and a CHECK holds them there. The code no longer reads them;
--    signed credit lines keep the range they disclosed, untouched.
-- 3. THE BONUS LADDER NO LONGER LEANS ON CASHBACK. Cashback is gone
--    (MESITA-6212 and the prepayments-only decision), so Small's bonus need
--    not exceed returning_bps. The 0–50 % range and Small ≤ Medium ≤ Big
--    stay. No bonus moves (live: 10 / 15 / 50 %).
-- 4. public.platform_prices: one row, three price maps in US dollars, each
--    a default for every country plus any country Pato lists: adding a
--    place, a year of Premier Pro, a year of Premier Max. Seeded from today's
--    live prices (the Creation setting enrichConsumerCreatePriceCents, and
--    US$99 / US$999 from code), so nothing a guest pays moves.
--
-- Safe on live data: additive columns and table, a backfill of one row, two
-- CHECK swaps on a one-row table. Idempotent.
--
-- Rollback: drop table public.platform_prices; alter table
-- public.cashback_defaults drop constraint cashback_defaults_fee_locked_check,
-- drop constraint cashback_defaults_voucher_prices_check, drop column
-- voucher_prices_cents; restore cashback_defaults_ladder_check from
-- 20261128050000_one_cashback_welcome_voucher.sql.

-- ━━━ 1. Typed voucher prices ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.voucher_prices_valid(p jsonb)
 returns boolean
 language sql
 immutable
 set search_path to 'pg_catalog'
as $function$
  select case
    when jsonb_typeof(p) <> 'object' then false
    when (select count(*) from jsonb_object_keys(p)) <> 3 or not (p ?& array['mxn', 'usd', 'cad']) then false
    else not exists (
      select 1
        from jsonb_each(p) as c(cur, prices)
       where jsonb_typeof(c.prices) <> 'object'
          or (select count(*) from jsonb_object_keys(c.prices)) <> 3
          or not (c.prices ?& array['voucher_200', 'voucher_1000', 'voucher_5000'])
          or exists (
               select 1 from jsonb_each(c.prices) as v(k, n)
                where jsonb_typeof(v.n) <> 'number'
                   or (v.n::text)::numeric <> trunc((v.n::text)::numeric)
                   or (v.n::text)::numeric < 1
                   or (v.n::text)::numeric > 99999999)
          or ((c.prices ->> 'voucher_200')::numeric > (c.prices ->> 'voucher_1000')::numeric)
          or ((c.prices ->> 'voucher_1000')::numeric > (c.prices ->> 'voucher_5000')::numeric))
  end
$function$;
comment on function internal.voucher_prices_valid(jsonb) is
  'MESITA-6354: the shape of cashback_defaults.voucher_prices_cents: mxn, usd and cad, each with voucher_200, voucher_1000 and voucher_5000 as whole hundredths 1..99,999,999, Small ≤ Medium ≤ Big. TWIN of voucherPricesRuleBroken in _shared/wallet/money.ts.';

alter table public.cashback_defaults add column if not exists voucher_prices_cents jsonb;

update public.cashback_defaults c
   set voucher_prices_cents = (
         select jsonb_object_agg(b.cur, jsonb_build_object(
                  'voucher_200',  (b.base::text)::bigint * c.small_price_mult,
                  'voucher_1000', (b.base::text)::bigint * c.medium_price_mult,
                  'voucher_5000', (b.base::text)::bigint * c.big_price_mult))
           from jsonb_each(c.voucher_base_cents) as b(cur, base))
 where c.voucher_prices_cents is null;

alter table public.cashback_defaults
  alter column voucher_prices_cents set default
    '{"mxn": {"voucher_200": 10000, "voucher_1000": 100000, "voucher_5000": 1000000},
      "usd": {"voucher_200": 500, "voucher_1000": 5000, "voucher_5000": 50000},
      "cad": {"voucher_200": 500, "voucher_1000": 5000, "voucher_5000": 50000}}'::jsonb;
update public.cashback_defaults
   set voucher_prices_cents = default
 where voucher_prices_cents is null;
alter table public.cashback_defaults alter column voucher_prices_cents set not null;

alter table public.cashback_defaults drop constraint if exists cashback_defaults_voucher_prices_check;
alter table public.cashback_defaults add constraint cashback_defaults_voucher_prices_check
  check (internal.voucher_prices_valid(voucher_prices_cents));

comment on column public.cashback_defaults.voucher_prices_cents is
  'MESITA-6354: each voucher''s price per selling currency, in hundredths, typed on Admin › Pricing. Replaces voucher_base_cents × *_price_mult (unread since).';

-- ━━━ 2. The fee, locked at 5 % ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.cashback_defaults
   set voucher_fee_min_bps = 500, voucher_fee_bps = 500, voucher_fee_max_bps = 500
 where voucher_fee_min_bps <> 500 or voucher_fee_bps <> 500 or voucher_fee_max_bps <> 500;
alter table public.cashback_defaults alter column voucher_fee_min_bps set default 500;
alter table public.cashback_defaults alter column voucher_fee_bps set default 500;
alter table public.cashback_defaults alter column voucher_fee_max_bps set default 500;
alter table public.cashback_defaults drop constraint if exists cashback_defaults_fee_locked_check;
alter table public.cashback_defaults add constraint cashback_defaults_fee_locked_check
  check (voucher_fee_min_bps = 500 and voucher_fee_bps = 500 and voucher_fee_max_bps = 500);

-- ━━━ 3. The ladder without cashback ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.cashback_defaults drop constraint if exists cashback_defaults_ladder_check;
alter table public.cashback_defaults add constraint cashback_defaults_ladder_check
  check (welcome_bonus_bps >= small_bonus_bps and small_bonus_bps <= medium_bonus_bps and medium_bonus_bps <= big_bonus_bps);

-- ━━━ 4. Platform prices ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.country_prices_valid(p jsonb)
 returns boolean
 language sql
 immutable
 set search_path to 'pg_catalog'
as $function$
  select jsonb_typeof(p) = 'object'
     and p ? 'default'
     and not exists (
       select 1 from jsonb_each(p) as e(k, n)
        where (e.k <> 'default' and e.k !~ '^[A-Z]{2}$')
           or jsonb_typeof(e.n) <> 'number'
           or (e.n::text)::numeric <> trunc((e.n::text)::numeric)
           or (e.n::text)::numeric < 50
           or (e.n::text)::numeric > 99999999)
$function$;
comment on function internal.country_prices_valid(jsonb) is
  'MESITA-6354: a price map of public.platform_prices: "default" plus two-letter upper-case country codes, each whole US cents 50..99,999,999. TWIN of countryPricesRuleBroken in _shared/pricing/platform-prices.ts.';

create table if not exists public.platform_prices (
  id                 boolean primary key default true check (id),
  place_create_cents jsonb not null default '{"default": 1000}'::jsonb check (internal.country_prices_valid(place_create_cents)),
  premier_pro_cents  jsonb not null default '{"default": 9900}'::jsonb  check (internal.country_prices_valid(premier_pro_cents)),
  premier_max_cents  jsonb not null default '{"default": 99900}'::jsonb check (internal.country_prices_valid(premier_max_cents)),
  updated_at         timestamptz not null default now(),
  updated_by         text
);

alter table public.platform_prices enable row level security;
revoke all on table public.platform_prices from public, anon, authenticated;
grant all on table public.platform_prices to service_role;
comment on table public.platform_prices is
  'MESITA-6354: the prices Pato sets on Admin › Pricing, in US cents, per country with a default: adding a place, a year of Premier Pro, a year of Premier Max. One row. Written only by admin-pricing-save; read by every door that charges. RLS on, no policy: Edge Functions only.';

insert into public.platform_prices (id, place_create_cents, updated_by)
select true,
       jsonb_build_object('default', coalesce(
         (select case when jsonb_typeof(a.enrichment_config -> 'enrichConsumerCreatePriceCents') = 'number'
                       and (a.enrichment_config ->> 'enrichConsumerCreatePriceCents')::numeric between 50 and 99999999
                      then trunc((a.enrichment_config ->> 'enrichConsumerCreatePriceCents')::numeric)::bigint end
            from public.app_config a where a.id = 1),
         1000)),
       'migration'
on conflict (id) do nothing;

-- Every save keeps the row it replaced: the undo.
create table if not exists public.platform_prices_history (
  id         bigint generated always as identity primary key,
  old_row    jsonb,
  new_row    jsonb not null,
  changed_by text,
  changed_at timestamptz not null default now()
);
alter table public.platform_prices_history enable row level security;
revoke all on table public.platform_prices_history from public, anon, authenticated;
grant all on table public.platform_prices_history to service_role;
comment on table public.platform_prices_history is
  'MESITA-6354: every change to public.platform_prices, old and new row, by whom and when. Written by the trigger platform_prices_history. RLS on, no policy.';

create or replace function internal.platform_prices_log()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  insert into public.platform_prices_history (old_row, new_row, changed_by)
  values (case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), new.updated_by);
  return new;
end;
$function$;

drop trigger if exists platform_prices_history on public.platform_prices;
create trigger platform_prices_history
  after insert or update on public.platform_prices
  for each row execute function internal.platform_prices_log();

-- A database reset keeps the prices: they are configuration, not data.
insert into public.admin_reset_preserve (table_name, reason) values
  ('platform_prices', 'MESITA-6354: the prices Pato sets on Admin › Pricing are configuration, not operational data.'),
  ('platform_prices_history', 'MESITA-6354: the save history of the platform prices, kept with them.')
on conflict (table_name) do nothing;
