-- MESITA-6759 — creating a place costs US$10, one time (Pato, 2026-12-11:
-- "lets make create 10$ USD ... i don't want to run out of cash"). Create +
-- Premier is US$130: this US$10 and Premier's US$120, which does not move.
--
-- The price (column place_create_cents) moves from US$1 to US$10. Admin ›
-- Pricing still owns it.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent. No schema change. An open Checkout keeps
-- the amount it was opened at.
--
-- Rollback: set place_create_cents back to '{"default": 100}' with an
-- Admin › Pricing save, or restore the row from platform_prices_history.

update public.platform_prices
   set place_create_cents = '{"default": 1000}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6759'
 where id
   and place_create_cents is distinct from '{"default": 1000}'::jsonb;

alter table public.platform_prices alter column place_create_cents set default '{"default": 1000}'::jsonb;
