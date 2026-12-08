-- MESITA-6388 — One price per product, the same in every country (the
-- pricing plan, approved by Pato 2026-12-08): Standard US$10 to add a place,
-- Premier Pro US$100 a year, Premier Max US$1,000 a year.
--
-- 1. Every country entry is removed from the three maps of
--    public.platform_prices; each keeps only "default". The jsonb shape stays
--    {"default": N}, so every reader keeps working.
-- 2. Premier Pro and Max move from US$99 / US$999 to US$100 / US$1,000 (the
--    brief's prices; shown to Pato at the gate). Adding a place keeps what
--    Admin › Pricing holds.
-- 3. A CHECK holds each map to "default" alone. Reversible (decision: on
--    MESITA-6388): if Pato picks local prices, drop
--    platform_prices_one_price_check and the country rows can come back.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent.
--
-- Rollback: alter table public.platform_prices drop constraint
-- platform_prices_one_price_check; restore the row from
-- public.platform_prices_history.

update public.platform_prices
   set place_create_cents = jsonb_build_object('default', place_create_cents -> 'default'),
       premier_pro_cents  = '{"default": 10000}'::jsonb,
       premier_max_cents  = '{"default": 100000}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6388'
 where id
   and (place_create_cents <> jsonb_build_object('default', place_create_cents -> 'default')
        or premier_pro_cents <> '{"default": 10000}'::jsonb
        or premier_max_cents <> '{"default": 100000}'::jsonb);

alter table public.platform_prices alter column premier_pro_cents set default '{"default": 10000}'::jsonb;
alter table public.platform_prices alter column premier_max_cents set default '{"default": 100000}'::jsonb;

alter table public.platform_prices drop constraint if exists platform_prices_one_price_check;
alter table public.platform_prices add constraint platform_prices_one_price_check check (
      place_create_cents - 'default' = '{}'::jsonb
  and premier_pro_cents  - 'default' = '{}'::jsonb
  and premier_max_cents  - 'default' = '{}'::jsonb);

comment on table public.platform_prices is
  'MESITA-6354, MESITA-6388: the prices Pato sets on Admin › Pricing, in US cents, one price per product for every country ({"default": N}; platform_prices_one_price_check): adding a place, a year of Premier Pro, a year of Premier Max. One row. Written only by admin-pricing-save; read by every door that charges. RLS on, no policy: Edge Functions only.';
