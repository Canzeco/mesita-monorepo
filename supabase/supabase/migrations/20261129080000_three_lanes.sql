-- MESITA-5162 (Pato, 2026-11-29): three lanes and four feeds.
--
-- `params.recipes` becomes Nearby · Popular · Premier (plus Pay and Prepay,
-- kept as stored). The twelve rows before them (catalogNearbyOrganic …
-- mapFamilyInorganic) are dropped: the Edge Functions and the admin read
-- only the new keys (discovery-config.ts RECIPE_ROWS), so a stale row
-- would only mislead a reader of the jsonb.
--
--   Nearby   half 0.5 km, exponent 4, Google 0.33, Foursquare 20, Premier 0
--   Popular  half 5 km,   exponent 2, Google 0.33, Foursquare 20, Premier 0
--   Premier  half 5 km,   exponent 4, Google 0.17, Foursquare 0.5, Premier 2
--
-- Feeds (discovery-feeds.ts): Home Nearby = Nearby + Premier, Home Popular
-- = Popular + Premier, Home Family = Nearby + Popular + Premier inside the
-- family, the Map = Popular + Premier with no distance in the score.
-- `catalog_rank_lanes` is unchanged: it ranks whichever two rows it is given.

update public.app_config
   set discovery_config = jsonb_set(
         discovery_config,
         '{params,recipes}',
         jsonb_build_object(
           'nearby',  '{"halfKm": 0.5, "distanceExp": 4, "googleExp": 0.33, "foursquareFactor": 1, "foursquareExponent": 20, "premierExp": 0, "offersExp": 0, "batch": 10}'::jsonb,
           'popular', '{"halfKm": 5, "distanceExp": 2, "googleExp": 0.33, "foursquareFactor": 1, "foursquareExponent": 20, "premierExp": 0, "offersExp": 0, "batch": 10}'::jsonb,
           'premier', '{"halfKm": 5, "distanceExp": 4, "googleExp": 0.17, "foursquareFactor": 1, "foursquareExponent": 0.5, "premierExp": 2, "offersExp": 0, "batch": 10}'::jsonb
         ) || jsonb_strip_nulls(jsonb_build_object(
           'pay', discovery_config #> '{params,recipes,pay}',
           'prepay', discovery_config #> '{params,recipes,prepay}'
         ))
       )
 where id = 1
   and discovery_config ? 'params';
