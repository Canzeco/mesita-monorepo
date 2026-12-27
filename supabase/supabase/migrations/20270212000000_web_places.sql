-- MESITA-8077: the places where the one-place web app is switched on.
--
-- place_web_pay is one flag for every place. The Mesita Mini pilot (Pato,
-- 2026-12-27, MESITA-8064) runs at one place at a time, so the web app's
-- credits and Pay Bill show only at the places listed here, and only while
-- the flag is on: the flag stays the kill switch for all of them.
--
-- app_config.web_places is the list of place ids. Empty, which is how it
-- lands, shows the web app nowhere, exactly as today with the flag off.
-- Read by _shared/core/web-places.ts, the one reader. No console page
-- writes it: a place is added or removed by a migration, the same way a
-- flag moves. An id of a place that does not exist is harmless, so such a
-- migration runs the same in CI and locally, where the place is missing:
--   update public.app_config
--      set web_places = array(select distinct unnest(web_places || '<place id>'::uuid))
--    where id = 1;
--
-- Additive and idempotent: one new column with a default. Nothing is
-- switched here.
--
-- Rollback: alter table public.app_config drop column web_places;

alter table public.app_config
  add column if not exists web_places uuid[] not null default '{}'::uuid[];

comment on column public.app_config.web_places is
  'MESITA-8077: the place ids where the one-place web app (rewards.mesita.ai) shows credits and Pay Bill, while the flag place_web_pay is on. Empty = nowhere. Read by _shared/core/web-places.ts; changed only by a migration.';
