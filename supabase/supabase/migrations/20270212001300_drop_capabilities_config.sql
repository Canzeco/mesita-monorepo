-- MESITA-8183 (Pato, 2026-12-30: "kill capabilities toggles"): the column behind
-- Admin's Capabilities page. MESITA-8177 removed the page and every read of
-- it, and is live, so nothing uses the column.
--
-- Rollback: alter table public.app_config
--   add column capabilities_config jsonb not null default '{}'::jsonb;
-- It held {"card": true, "rewards": false}.

alter table public.app_config drop column if exists capabilities_config;
