-- MESITA-6932 — the score overlay goes off in production (Pato 2026-12-14:
-- the ranking debug box sat on place photos in Discover).
--
-- Home's score tag is drawn only while app_config.discovery_config.general
-- .showScores is the boolean true (MESITA-4757; off by default since
-- MESITA-6748). The live row still had it on, so every phone and the guest
-- web drew the tag. This sets that one key to false.
--
--   · Only general.showScores changes; general.requireActive and every other
--     key are left as stored. No app build is needed: the catalog Edge
--     Function sends showScores on every rank.
--   · Rollback: Admin › Discovery › Score overlay turns it back on.
--   · app_config_set_updated_at moves updated_at, so a console page loaded
--     before this ran answers "Config changed, reload" instead of saving over
--     it.
--
-- Safe on live data and idempotent: one row, one key, the same value however
-- often it runs; no row, nothing to do. No schema change.

update public.app_config
   set discovery_config = jsonb_set(
         coalesce(discovery_config, '{}'::jsonb),
         '{general}',
         coalesce(discovery_config -> 'general', '{}'::jsonb) || '{"showScores": false}'::jsonb,
         true)
 where id = 1
   and (discovery_config -> 'general' -> 'showScores') is distinct from 'false'::jsonb;
