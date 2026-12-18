-- MESITA-7415: no minimum Google stars, reviews or Popularity anywhere.
-- The search bars, Create, Google Search and the Map stop reading these keys in
-- the same merge; unknown keys under `map` and `params` survive a save, so the
-- stored copies are removed here. The functions live before this merge read a
-- missing key as its default, so either order of deploy is safe.
update public.app_config
   set discovery_config = discovery_config
         #- '{map,minRating}'
         #- '{map,minReviews}'
         #- '{map,minPopularity}'
         #- '{name,popularityFloor}'
         #- '{params,popularity}'
 where id = 1;
