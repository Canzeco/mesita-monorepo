-- MESITA-5202 (Pato, 2026-11-29): "the lanes must be 7: Nearby Organic,
-- Nearby Inorganic, Popular Organic, Popular Inorganic, Map Organic, Map
-- Inorganic, Paypage Inorganic".
--
-- The Map gets its own two lanes. `params.recipes.map` and `.mapPremier`
-- start as copies of the live `popular` and `popularPremier` rows (what the
-- Map read until now), so the Map does not reorder until the operator tunes
-- them in Admin › Discovery. The other five keys stay: Inorganic and
-- Paypage Inorganic are new labels on `nearbyPremier`, `popularPremier` and
-- `pay`, never new keys (a renamed key resets live config).
--
-- Runs once per key: a row that already has a key keeps it.

update public.app_config
   set discovery_config = jsonb_set(
         discovery_config,
         '{params,recipes,map}',
         discovery_config #> '{params,recipes,popular}'
       )
 where id = 1
   and discovery_config #> '{params,recipes,popular}' is not null
   and not (discovery_config #> '{params,recipes}' ? 'map');

update public.app_config
   set discovery_config = jsonb_set(
         discovery_config,
         '{params,recipes,mapPremier}',
         discovery_config #> '{params,recipes,popularPremier}'
       )
 where id = 1
   and discovery_config #> '{params,recipes,popularPremier}' is not null
   and not (discovery_config #> '{params,recipes}' ? 'mapPremier');
