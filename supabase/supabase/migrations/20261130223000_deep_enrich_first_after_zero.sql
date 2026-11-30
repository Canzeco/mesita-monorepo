-- MESITA-5285: Updation's "First after 0 views" runs a level right after the
-- place is created. Deep Enrich's first-after is enrichRequestThreshold, which
-- this CHECK held to 1-100. Recreate it with 0-100 (body otherwise unchanged
-- from 20261114230500).

alter table public.app_config
  drop constraint if exists app_config_enrichment_config_check;

alter table public.app_config
  add constraint app_config_enrichment_config_check check (
    jsonb_typeof(enrichment_config) = 'object'
    and coalesce((enrichment_config->>'enrichGatherGoogleImages')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichGatherInstagramDepth')::int, -1) between 1 and 30
    and coalesce((enrichment_config->>'enrichGatherInstagramPosts')::int, -1) between 0 and 30
    and coalesce((enrichment_config->>'enrichGatherInstagramPosts')::int, 999)
        <= coalesce((enrichment_config->>'enrichGatherInstagramDepth')::int, 0)
    and coalesce((enrichment_config->>'enrichGatherReviews')::int, -1) between 0 and 100
    and jsonb_typeof(enrichment_config->'enrichImageVisionEnabled') = 'boolean'
    and coalesce((enrichment_config->>'enrichAnalyzeGoogleImages')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichAnalyzeInstagramImages')::int, -1) between 0 and 30
    and coalesce((enrichment_config->>'enrichSaveTotalImages')::int, -1) between 0 and 10
    and jsonb_typeof(enrichment_config->'enrichSaveImagesToStorage') = 'boolean'
    and jsonb_typeof(enrichment_config->'enrichImageAnalysisPrompt') = 'string'
    and length(enrichment_config->>'enrichImageAnalysisPrompt') <= 4000
    and jsonb_typeof(enrichment_config->'enrichImageSortingPrompt') = 'string'
    and length(enrichment_config->>'enrichImageSortingPrompt') <= 4000
    and coalesce(enrichment_config->>'enrichSynthesisQuality', '') in ('efficient', 'economy', 'standard', 'high')
    and coalesce(enrichment_config->>'enrichVisionQuality', '') in ('efficient', 'economy', 'standard', 'high')
    and coalesce(enrichment_config->>'enrichPerplexityPreset', '') in (
      'fast-search', 'pro-search', 'deep-research', 'advanced-deep-research'
    )
    and coalesce((enrichment_config->>'enrichDiscoverWebsiteN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverInstagramN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverFacebookN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverOpentableN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichDiscoverUbereatsN')::int, -1) between 0 and 10
    and coalesce((enrichment_config->>'enrichRequestThreshold')::int, -1) between 0 and 100
  );
