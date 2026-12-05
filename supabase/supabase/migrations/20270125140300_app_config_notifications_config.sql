-- MESITA-5697 (Genesis L3, point 36; M, the Notifications row): which events
-- send a push is configuration.
--
-- app_config.notifications_config holds one switch per event type:
-- { "<event type>": true | false }. The event types and their defaults are
-- code (_shared/notifications/policy.ts, the one reader); a missing key reads
-- its default, so the empty blob this column lands with answers the spec's
-- table before any save. The switches decide the push on iOS and Android
-- only; the in-app notification list shows every event either way. Written by
-- the admin console through the `notifications` section of
-- admin-config-update.
--
-- Additive and idempotent: one new column with a default, so the live row
-- lands with nothing stored and no function that runs today reads it.

alter table public.app_config
  add column if not exists notifications_config jsonb not null default '{}'::jsonb;

comment on column public.app_config.notifications_config is
  'MESITA-5697: push switches. { "<event type>": true | false }; a missing key reads the default in _shared/notifications/policy.ts, the one reader. Written by the admin console (the notifications section).';
