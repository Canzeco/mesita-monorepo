-- MESITA-6697 — adding a place costs US$1, one time (Pato, 2026-12-11): a
-- spam filter, never shown or charged as yearly, no cap on how many places
-- an account adds, and never credited toward Premier.
--
-- The add price (column place_create_cents) moves from US$10 to US$1.
-- Admin › Pricing still owns it. US$1 is above Stripe's US$0.50 floor and
-- platform_prices' own CHECK.
--
-- Safe on live data: one row, rewritten in place; the history trigger keeps
-- the row it replaced. Idempotent. No schema change.
--
-- Rollback: set place_create_cents back to '{"default": 1000}' with an
-- Admin › Pricing save, or restore the row from platform_prices_history.

update public.platform_prices
   set place_create_cents = '{"default": 100}'::jsonb,
       updated_at = now(),
       updated_by = 'migration MESITA-6697'
 where id
   and place_create_cents is distinct from '{"default": 100}'::jsonb;

alter table public.platform_prices alter column place_create_cents set default '{"default": 100}'::jsonb;
