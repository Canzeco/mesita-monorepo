-- MESITA-6531 (Doctor 2026-12-09, MESITA-6525 5.1 and 6.4): the stored
-- discovery_config and reservations_config hold only what their readers read.
--
-- Data only. Every edit is path by path (`#-`, `jsonb_set`), so every value an
-- operator set and every key not named here is kept; no key is renamed. A path
-- that is already absent is a no-op, so the migration is safe on the row the
-- migrations build in a fresh database too.
--
-- 1. starsExp on the six score lanes. normalizeRecipes reads `starsExp` and a
--    row without it reads the code default, 12, which no operator sees on the
--    stored row. Write 12 where it is missing; a stored value is kept. Pay and
--    Credits rank by credit then distance (laneScoreWired, MESITA-6209) and
--    read only `batch`, so they get none.
-- 2. Map batch 50. `LANE_BATCH_MAX` is 50 (a weave stays within one 100-id
--    fill); a stored 100 on `map` / `mapPremier` read clamped and logged a
--    config_clamped warning on every Map rank (191 a day).
-- 3. The 36 stored paths nothing reads:
--    - `foursquareFactor` on all eight rows (8): the Foursquare boost is
--      1 + raw^foursquareExponent since MESITA-6210; the factor has no reader.
--    - Pay and Credits' score numbers (2 × 7 = 14): halfKm, distanceExp,
--      googleExp, offersExp, timingExp, premierExp, foursquareExponent. Only
--      `batch` is read from those rows (MESITA-6209).
--    - `premierExp` on the organic rows nearby, popular, map (3): forced to 0
--      (isOrganicRow).
--    - `offersExp` on the six feed lanes (6): forced to 0 (offersOpen is Pay
--      and Credits only).
--    - `params.proximity` (halfKm, exponent), `params.popularity.starsPower`,
--      `params.shuffle` (temperature) and `map.popularityRoot` (5): replaced
--      by the recipes in Ranking v2 (MESITA-4454) and unread since.
--      `params.popularity.root` stays: the Search bar's Minimum Google reads it.
--    The normalizer still emits the forced and v2-retired numbers, so an Admin
--    › Discovery save writes them back at the values the code uses; that is
--    harmless (they change no ranking) and is a code change, not this one.
-- 4. reservations_config.unlimitedReservations: retired by MESITA-6329 (the
--    monthly cap always applies); the normalizer drops it on save.

do $$
declare
  feed_lanes constant text[] := array['nearby', 'nearbyPremier', 'popular', 'popularPremier', 'map', 'mapPremier'];
  all_rows constant text[] := feed_lanes || array['pay', 'credits'];
  money_dead constant text[] := array['halfKm', 'distanceExp', 'googleExp', 'offersExp', 'timingExp', 'premierExp', 'foursquareExponent'];
  r text;
  f text;
  cfg jsonb;
begin
  select discovery_config into cfg from public.app_config where id = 1 for update;
  if cfg is null then
    return;
  end if;

  -- 1. starsExp: 12 where a stored feed lane has none.
  foreach r in array feed_lanes loop
    if jsonb_typeof(cfg #> array['params', 'recipes', r]) = 'object'
       and cfg #> array['params', 'recipes', r, 'starsExp'] is null then
      cfg := jsonb_set(cfg, array['params', 'recipes', r, 'starsExp'], '12'::jsonb);
    end if;
  end loop;

  -- 2. The Map's two lanes: batch at most LANE_BATCH_MAX (50).
  foreach r in array array['map', 'mapPremier'] loop
    if jsonb_typeof(cfg #> array['params', 'recipes', r, 'batch']) = 'number'
       and (cfg #>> array['params', 'recipes', r, 'batch'])::numeric > 50 then
      cfg := jsonb_set(cfg, array['params', 'recipes', r, 'batch'], '50'::jsonb);
    end if;
  end loop;

  -- 3. The 36 unread paths.
  foreach r in array all_rows loop
    cfg := cfg #- array['params', 'recipes', r, 'foursquareFactor'];
  end loop;
  foreach r in array array['pay', 'credits'] loop
    foreach f in array money_dead loop
      cfg := cfg #- array['params', 'recipes', r, f];
    end loop;
  end loop;
  foreach r in array array['nearby', 'popular', 'map'] loop
    cfg := cfg #- array['params', 'recipes', r, 'premierExp'];
  end loop;
  foreach r in array feed_lanes loop
    cfg := cfg #- array['params', 'recipes', r, 'offersExp'];
  end loop;
  cfg := cfg #- '{params,proximity}' #- '{params,popularity,starsPower}' #- '{params,shuffle}' #- '{map,popularityRoot}';

  update public.app_config set discovery_config = cfg where id = 1;
end
$$;

-- 4. The retired reservations switch.
update public.app_config
   set reservations_config = reservations_config - 'unlimitedReservations'
 where id = 1 and reservations_config ? 'unlimitedReservations';
