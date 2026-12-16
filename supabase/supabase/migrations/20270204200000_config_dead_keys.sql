-- MESITA-7153: the admin parameters nothing reads leave the database too.
--
-- app_config_enrichment_config_check still demanded keys the Enricher no
-- longer stores. `enrichRequestThreshold` went with MESITA-6926, so since then
-- every save of Creation, Updation and the web-search preset was refused by
-- this CHECK. The four others leave the code with this issue. Recreate it over
-- the keys the code stores (_shared/enrich/enrichment-config.ts); a Deno test
-- holds the two together.

alter table public.app_config
  drop constraint if exists app_config_enrichment_config_check;

update public.app_config
   set enrichment_config = enrichment_config
         - 'enrichRequestThreshold' - 'enrichConsumerMinGoogleReviews'
         - 'enrichGatherInstagramPosts' - 'enrichGatherReviews'
         - 'enrichSynthesisQuality' - 'enrichVisionQuality'
         - 'enrichConsumerCreatePriceCents',
       discovery_config = discovery_config
         #- '{params,proximity}' #- '{params,shuffle}'
         #- '{params,popularity,starsPower}' #- '{params,mix,growthWeightCap}'
         #- '{map,popularityRoot}' #- '{map,catalogPageSize}',
       notifications_config = notifications_config - 'other'
 where id = 1;

alter table public.app_config
  add constraint app_config_enrichment_config_check check (
    jsonb_typeof(enrichment_config) = 'object'
    and coalesce((enrichment_config->>'enrichGatherGoogleImages')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichGatherInstagramDepth')::int, -1) between 1 and 30
    and jsonb_typeof(enrichment_config->'enrichImageVisionEnabled') = 'boolean'
    and coalesce((enrichment_config->>'enrichAnalyzeGoogleImages')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichAnalyzeInstagramImages')::int, -1) between 0 and 30
    and coalesce((enrichment_config->>'enrichSaveTotalImages')::int, -1) between 0 and 10
    and jsonb_typeof(enrichment_config->'enrichSaveImagesToStorage') = 'boolean'
    and jsonb_typeof(enrichment_config->'enrichImageAnalysisPrompt') = 'string'
    and length(enrichment_config->>'enrichImageAnalysisPrompt') <= 4000
    and jsonb_typeof(enrichment_config->'enrichImageSortingPrompt') = 'string'
    and length(enrichment_config->>'enrichImageSortingPrompt') <= 4000
    and coalesce(enrichment_config->>'enrichPerplexityPreset', '') in (
      'fast-search', 'pro-search', 'deep-research', 'advanced-deep-research'
    )
    and coalesce((enrichment_config->>'enrichDiscoverWebsiteN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverInstagramN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverFacebookN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverOpentableN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverUbereatsN')::int, -1) between 0 and 10
  );
