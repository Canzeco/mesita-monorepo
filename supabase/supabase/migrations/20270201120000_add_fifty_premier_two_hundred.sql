-- MESITA-6902 — adding a place costs US$50, one time, and Premier US$200 a
-- year, one time, never renewing (Pato, 2026-12-14: Mesita adds the best
-- places of each city by hand, then small places pay to be added beside
-- them, sold by referrers). Add + Premier is US$250.
--
-- The prices (columns place_create_cents and premier_pro_cents) move from
-- US$10 and US$120. Admin › Payments still owns them: a save there, for the
-- same numbers, makes each price's Stripe Price (platform_stripe_prices);
-- until then a Checkout charges the saved amount inline.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent. No schema change. An open Checkout keeps
-- the amount it was opened at.
--
-- Rollback: set the two prices back to '{"default": 1000}' and
-- '{"default": 12000}' with an Admin › Payments save, or restore the row
-- from platform_prices_history.

update public.platform_prices
   set place_create_cents = '{"default": 5000}'::jsonb,
       premier_pro_cents = '{"default": 20000}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6902'
 where id
   and (place_create_cents is distinct from '{"default": 5000}'::jsonb
        or premier_pro_cents is distinct from '{"default": 20000}'::jsonb);

alter table public.platform_prices alter column place_create_cents set default '{"default": 5000}'::jsonb;
alter table public.platform_prices alter column premier_pro_cents set default '{"default": 20000}'::jsonb;
