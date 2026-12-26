-- MESITA-7917: app_config.discovery_config.params loses `recipes` and `mix`, the
-- lane rows and merge settings params.feeds replaced on 2026-12-18 (MESITA-7432).
--
-- Production, read-only, 2026-12-26: one app_config row, params keys mix, feeds,
-- recipes. No SQL function, view, policy, trigger, cron command or CHECK reads
-- either key, except both ranks at '{params,mix,growthWeightCap}', which is not
-- set, so they keep their default. No Edge Function, admin page or workflow
-- reads them. The last readers, six consumer-web-* functions kept for old
-- phone builds, were deleted under MESITA-5883 before this merged.
--
-- Lock: one row of app_config, for one update.
--
-- Rollback: a follow-up migration puts back the live values read 2026-12-26:
--   update public.app_config
--      set discovery_config = jsonb_set(jsonb_set(discovery_config, '{params,mix}',
--    '{"adEvery": 1, "temperature": {"nearby": 0.5, "popular": 0.5}, "premierMultiplier": 3}'::jsonb),
--    '{params,recipes}',
--    '{
--     "map": {"batch": 50, "halfKm": 5, "starsExp": 2, "googleExp": 0.33, "offersExp": 0, "timingExp": 0.5, "premierExp": 0, "distanceExp": 2, "foursquareExponent": 20},
--     "pay": {"batch": 20, "halfKm": 0.5, "starsExp": 2, "googleExp": 0.33, "offersExp": 10, "timingExp": 0, "premierExp": 0, "distanceExp": 5, "foursquareExponent": 20},
--     "nearby": {"batch": 5, "halfKm": 0.5, "starsExp": 2, "googleExp": 0.33, "offersExp": 0, "timingExp": 4, "premierExp": 0, "distanceExp": 5, "foursquareExponent": 20},
--     "places": {"batch": 10, "halfKm": 3, "starsExp": 2, "googleExp": 0.33, "offersExp": 0, "timingExp": 2, "premierExp": 0, "distanceExp": 2, "foursquareExponent": 20},
--     "credits": {"batch": 20, "halfKm": 0.5, "starsExp": 2, "googleExp": 0.33, "offersExp": 5, "timingExp": 0, "premierExp": 0, "distanceExp": 5, "foursquareExponent": 20},
--     "popular": {"batch": 10, "halfKm": 10, "starsExp": 2, "googleExp": 0.33, "offersExp": 0, "timingExp": 0.5, "premierExp": 0, "distanceExp": 3, "foursquareExponent": 20},
--     "mapPremier": {"batch": 50, "halfKm": 5, "starsExp": 2, "googleExp": 0.2, "offersExp": 0, "timingExp": 0.5, "premierExp": 2, "distanceExp": 2, "foursquareExponent": 10},
--     "nearbyPremier": {"batch": 5, "halfKm": 0.5, "starsExp": 2, "googleExp": 0.2, "offersExp": 0, "timingExp": 4, "premierExp": 2, "distanceExp": 5, "foursquareExponent": 10},
--     "placesPremier": {"batch": 10, "halfKm": 3, "starsExp": 2, "googleExp": 0.2, "offersExp": 0, "timingExp": 2, "premierExp": 2, "distanceExp": 2, "foursquareExponent": 10},
--     "popularPremier": {"batch": 10, "halfKm": 10, "starsExp": 2, "googleExp": 0.2, "offersExp": 0, "timingExp": 0.5, "premierExp": 2, "distanceExp": 3, "foursquareExponent": 10}}'::jsonb)
--    where id = 1;

update public.app_config
   set discovery_config = discovery_config #- '{params,recipes}' #- '{params,mix}'
 where id = 1
   and (discovery_config -> 'params') ?| array['recipes', 'mix'];
