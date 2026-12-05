-- MESITA-5537 (Genesis Rule 3, O1): feature flags.
--
-- There is only production, so unfinished work ships dark behind a flag.
-- app_config.feature_flags is the one switch list: { "<flag>": true } turns a
-- flag on; a missing key, false or anything that is not the boolean true
-- reads as off (_shared/core/flags.ts, the one reader). Written by the admin
-- console through the `flags` section of admin-config-update.
--
-- Additive and idempotent: one new column with a default, so the live row
-- lands with every flag off and no function that runs today reads it.

alter table public.app_config
  add column if not exists feature_flags jsonb not null default '{}'::jsonb;

comment on column public.app_config.feature_flags is
  'MESITA-5537: feature flags. { "<flag>": true } is on; a missing key reads as off. Read by _shared/core/flags.ts; written by the admin console (the flags section).';
