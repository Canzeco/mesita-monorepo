-- MESITA-6951 — adding a place costs US$20, one time (Pato, 2026-12-14,
-- hours after MESITA-6902 set US$50: US$50 is a wall for a small place
-- before Mesita has guests). Premier stays US$200 a year, and an add with
-- Premier now charges US$200 in all: the add is included in the yearly
-- price (placeCreateParts in _shared/places/place-create-payment.ts), so
-- only this one price moves.
--
-- Admin › Payments still owns the price: a save there, for the same number,
-- makes its Stripe Price (platform_stripe_prices); until then a Checkout
-- charges the saved amount inline.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent. No schema change. An open Checkout keeps
-- the amount it was opened at.
--
-- Rollback: set the price back to '{"default": 5000}' with an Admin ›
-- Payments save, or restore the row from platform_prices_history.

update public.platform_prices
   set place_create_cents = '{"default": 2000}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6951'
 where id
   and place_create_cents is distinct from '{"default": 2000}'::jsonb;

alter table public.platform_prices alter column place_create_cents set default '{"default": 2000}'::jsonb;
