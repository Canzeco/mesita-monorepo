-- Timing exponent: Popular and Map lanes at 0.33 (MESITA-5380, Pato,
-- 2026-12-01: "set popular and map to 0.33"). Nearby stays 1, Pay Bill and
-- Buy Credits 0. At 1 Timing swung these lanes by the full open/closed gap
-- (about 20×), more than Popularity spreads places; at 0.33 it nudges.
update public.app_config c
   set discovery_config = (
     select jsonb_set(c.discovery_config, '{params,recipes}',
              (c.discovery_config #> '{params,recipes}') || jsonb_object_agg(k, v || '{"timingExp": 0.33}'::jsonb))
       from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
      where k in ('popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp')
 where c.id = 1
   -- Only a row that stores its own Timing exponent (the live one): a lane
   -- without the key reads the code default, 0.33 too.
   and exists (select 1 from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
                where k in ('popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp');
