-- MESITA-5417: Nearby's Timing exponent 16 -> 8 (Pato, 2026-12-01: "Yes,
-- set 8"). Measured on the 292 live places over the week ahead: at 16 a
-- place open now gains x5.8 while the top place gains x4,604 over the
-- median, because a place open few hours holds more Rush in each; at 8 the
-- same two read x2.4 and x27. Popular, the Map, Pay Bill and Buy Credits
-- are untouched.
update public.app_config c
   set discovery_config = (
     select jsonb_set(c.discovery_config, '{params,recipes}',
              (c.discovery_config #> '{params,recipes}') || jsonb_object_agg(k,
                v || jsonb_build_object('timingExp', 8)))
       from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
      where k in ('nearby', 'nearbyPremier') and v ? 'timingExp')
 where c.id = 1
   -- Only a row that stores its own Timing exponent (the live one): a lane
   -- without the key reads the code default, the same value.
   and exists (select 1 from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
                where k in ('nearby', 'nearbyPremier') and v ? 'timingExp');
