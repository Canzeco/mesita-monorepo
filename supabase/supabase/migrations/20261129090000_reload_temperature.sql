-- MESITA-5170 (Pato, 2026-11-29, gate d1a): a new feed on every reload.
--
-- At Temperature 0.1 the top 3-5 cards of each weave almost never move
-- (ranks 1-2 swap 0.1% of the time), so a reload looked like the same feed.
-- Family goes to 0.5 (its top mixes: ranks 1-2 swap 20% of the time);
-- Nearby to 0.25 (the top moves a little but stays near). Popular keeps its
-- stored value. Admin › Discovery › Feeds still edits all three.

update public.app_config
   set discovery_config = jsonb_set(
         jsonb_set(discovery_config, '{params,mix,temperature,family}', '0.5'::jsonb),
         '{params,mix,temperature,nearby}', '0.25'::jsonb)
 where id = 1
   and discovery_config #> '{params,mix,temperature}' is not null;
