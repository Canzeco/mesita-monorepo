-- MESITA-6218: Nearby's Timing exponent 3 -> 4 (Pato, 2026-12-06: "Yes, set
-- to 4"). Measured on MESITA-6217's five periods (p0 = this hour's Rush when
-- open), 292 live places, 210 top-10 lists: at 3 a Nearby top 10 holds 1.77
-- closed places, at 4 1.58, for -0.6% Google quality and +60 m. Popular, the
-- Map, Pay Bill and Buy Credits are untouched.
update public.app_config c
   set discovery_config = (
     select jsonb_set(c.discovery_config, '{params,recipes}',
              (c.discovery_config #> '{params,recipes}') || jsonb_object_agg(k,
                v || jsonb_build_object('timingExp', 4)))
       from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
      where k in ('nearby', 'nearbyPremier') and v ? 'timingExp')
 where c.id = 1
   -- Only a row that stores its own Timing exponent (the live one): a lane
   -- without the key reads the code default, the same value.
   and exists (select 1 from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
                where k in ('nearby', 'nearbyPremier') and v ? 'timingExp');
