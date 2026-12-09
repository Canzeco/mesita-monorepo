-- MESITA-6462 (pricing plan step 2, part 2 of 5): the Premier checkout doors
-- write the first premier_subscriptions rows, so each row now says which
-- Stripe mode its ids live in, as every other Stripe-backed table does
-- (premier_refill_purchases, place_creation_payments, …). The webhook (C8),
-- the cron net and admin-premier-ops read the row's Stripe objects with the
-- key of that mode, and admin reset's storage check counts a live row as
-- live money (reset-database.ts LIVEMODE_TABLES; its SQL discovers the
-- column at run time).
--
-- The table is empty in the cloud (no writer before this PR), so the default
-- only spares older fixtures; the doors always write it.
--
-- Rollback: alter table public.premier_subscriptions drop column livemode.

alter table public.premier_subscriptions
  add column livemode boolean not null default false;

comment on column public.premier_subscriptions.livemode is
  'MESITA-6462: the Stripe mode of this row''s session and subscription (STRIPE_MODE when the door opened it).';
