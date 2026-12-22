-- MESITA-7700: Capabilities, the four switches that hide a whole product
-- everywhere (Pato, 2026-12-22: "they are hidden, not deleted").
--
-- app_config.capabilities_config is { "<capability>": true | false } for
-- reservations, payments, premier and rewards. A missing key reads as that
-- capability's default (_shared/core/capabilities.ts, the one reader):
-- reservations, payments and premier on, rewards off. So the empty blob this
-- column lands with is today's behaviour, and nothing is switched here.
-- Written by the admin console's Capabilities page through the
-- `capabilities` section of admin-config-update.
--
-- Not feature_flags: a flag ships unfinished work dark, is off when missing,
-- moves only by a migration and is deleted once its feature is on for good.
-- A capability is a product that exists, is on when missing, and is switched
-- by an operator.
--
-- Additive and idempotent: one new column with a default.

alter table public.app_config
  add column if not exists capabilities_config jsonb not null default '{}'::jsonb;

comment on column public.app_config.capabilities_config is
  'MESITA-7700: capabilities. { "<capability>": false } hides that product everywhere; a missing key reads as its default (reservations, payments, premier on; rewards off). Read by _shared/core/capabilities.ts; written by Admin › Capabilities.';
