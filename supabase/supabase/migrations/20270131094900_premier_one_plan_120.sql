-- MESITA-6696 — Premier is one plan (Pato, 2026-12-11): Free and Premier
-- only, US$120 a year, a one-time Checkout payment that never renews by
-- itself. Pro and Max leave; Max may come back.
--
-- 1. The Premier price (column premier_pro_cents, tier 1, the only tier any
--    door sells now) moves from US$100 to US$120. Admin › Pricing still owns
--    it: the price rises with traffic by a save there, not by a migration.
-- 2. premier_max_cents is left as stored (US$1,000): no door sells Max
--    (SOLD_TIERS in _shared/premier/premier-purchase.ts refuses it), and
--    Admin › Pricing's Pro < Max check keeps passing.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent. No schema change.
--
-- Rollback: set premier_pro_cents back to '{"default": 10000}' with an
-- Admin › Pricing save, or restore the row from platform_prices_history.

update public.platform_prices
   set premier_pro_cents = '{"default": 12000}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6696'
 where id
   and premier_pro_cents is distinct from '{"default": 12000}'::jsonb;

alter table public.platform_prices alter column premier_pro_cents set default '{"default": 12000}'::jsonb;

comment on table public.platform_prices is
  'MESITA-6354, MESITA-6388, MESITA-6696: the prices Pato sets on Admin › Pricing, in US cents, one price per product for every country ({"default": N}; platform_prices_one_price_check): adding a place, a year of Premier (column premier_pro_cents, tier 1, the one plan sold), and premier_max_cents, kept for Max, which no door sells. One row. Written only by admin-pricing-save; read by every door that charges. RLS on, no policy: Edge Functions only.';
