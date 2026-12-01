-- MESITA-5312 (Pato, 2026-11-30): "now we have Buy Credits and Pay Bill
-- pages. two different pages there. not one. so create two different rows
-- in the admin console in the discovery section".
--
-- `params.recipes.credits` (Buy Credits Inorganic) starts as a copy of the
-- live `pay` row (Paypage Inorganic, now Pay Bill Inorganic), so neither
-- page changes until the operator tunes them apart in Admin › Discovery.
-- `pay` keeps its key: a renamed key resets live config.
--
-- Runs once: a row that already has `credits` keeps it.

update public.app_config
   set discovery_config = jsonb_set(
         discovery_config,
         '{params,recipes,credits}',
         discovery_config #> '{params,recipes,pay}'
       )
 where id = 1
   and discovery_config #> '{params,recipes,pay}' is not null
   and not (discovery_config #> '{params,recipes}' ? 'credits');
