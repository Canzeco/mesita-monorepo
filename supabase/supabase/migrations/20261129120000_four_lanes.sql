-- MESITA-5176 (Pato, 2026-11-29): "THE LANES MUST BE THESE ONES: Nearby
-- Organic, Nearby Premier, Popular Organic, Popular Premier".
--
-- `params.recipes.premier` (MESITA-5162's one inorganic lane) splits into
-- `nearbyPremier` and `popularPremier`, each a copy of the live Premier
-- row, so no feed reorders until the operator tunes them in Admin ›
-- Discovery. `nearby` and `popular` keep their keys (Nearby Organic and
-- Popular Organic). Home Nearby = nearby + nearbyPremier; Home Popular and
-- the Map = popular + popularPremier (discovery-feeds.ts).
--
-- Runs once: a row that already has either new key is left alone.

update public.app_config
   set discovery_config = jsonb_set(
         discovery_config,
         '{params,recipes}',
         (discovery_config #> '{params,recipes}') - 'premier'
           || jsonb_build_object(
                'nearbyPremier', discovery_config #> '{params,recipes,premier}',
                'popularPremier', discovery_config #> '{params,recipes,premier}'
              )
       )
 where id = 1
   and discovery_config #> '{params,recipes,premier}' is not null
   and not (discovery_config #> '{params,recipes}' ? 'nearbyPremier')
   and not (discovery_config #> '{params,recipes}' ? 'popularPremier');
