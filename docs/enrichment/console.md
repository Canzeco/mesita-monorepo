# The Enricher settings

The Enricher's live settings are one JSON blob, `app_config.enrichment_config`, edited from three admin pages and saved through one Edge Function section. This page says where each setting is edited, how a save is guarded against overwriting someone else's save, which prompts an operator can read and which they can change, and how the pipeline reads the blob. The live values are documented by the console itself; this page never copies them.

## Where each setting is edited

- **Settings › Places › Creation** — the build's settings, under the Create card (Create runs the build and Rebuild repeats it), then the Create knobs: the create-on-open switches, the paid add, guest previews, categories outside Categories ([the Creation page](../creation/creation-page.md)). The build's settings (`PipelineSettings.tsx`):
  - **Links**: how many candidates each Firecrawl search may return for the website, Instagram, Facebook, OpenTable and Uber Eats (0 skips that source, 10 at most), plus the Resolver's prompt.
  - **Reviews**: the 100 newest Google reviews, fixed in code, not a knob.
  - **Images**: the image funnel (how many Google photos and Instagram posts to gather and analyze, vision on or off, mirror to storage on or off, how many to keep, ten at most) and the two editable prompts ([Images](ladder-images.md)).
  - **Models and prompts**: links to the model choices and the read-only prompts.
- **Settings › Places › Updation** — the view schedules of all three levels: Fast Update and Deep Update with their On switches, Rebuild with its Every M views ([the Updation page](../updation/updation-page.md)).
- **Admin › Settings › Places › Creation › Models**: the Enricher's web-search preset (`enrichPerplexityPreset`), saved with Creation's Save through the same section (MESITA-7319; it sat on its own Models page before). The Enricher's OpenAI model is fixed in code.

The trigger grid is a separate blob, `app_config.enrichment_triggers`, with no console ([triggers and pins](triggers-and-pins.md)).

## The blob

`app_config.enrichment_config` carries every process knob, `enrich`-prefixed on the wire (`enrichGatherGoogleImages`, `enrichGatherInstagramDepth`, `enrichConsumerCreatesPerDay`, …), the Update levels' keys (`updateEnabled`, `updateFirstAfterViews`, `reviewsUpdateEveryViews`, …) and the Categories limits. A DB CHECK (`app_config_enrichment_config_check`) bounds the numbers; it refuses the whole save when a key it names is missing, so it names only keys the code writes (pinned by `enrichment-config.test.ts`). The price to add a place is not here: it is set on Payments. `_shared/enrich/enrichment-config.ts` normalizes it. A failed read falls back to defaults and is logged, except where money or quota hangs on it: the paid create, its checkout and the guest preview meter load it strictly (`loadEnrichmentConfigStrict`) and fail closed. Each run stores its trigger (`manual`, `on_create`, `on_visit`) in its cost object.

## Saving

Creation and Updation are sections of Settings › Places and share one editor (`useCrenupEditor` in `apps/web-admin/src/app/(app)/enricher-config/CrenupClient.tsx`), saved by the page's one Save. That save calls `admin-config-update` with `section: "enricher"`, the knobs flat on the body, and `expectedUpdatedAt`, the stamp the page loaded.

- It sends only the keys this page changed (`changedPayload`), so an open tab never writes back knobs another tab saved since. The image funnel's six counts travel together, because the EF checks them as one chain. The full set of keys a page can send is `savePayload`, pinned by an exact key test. Model tiers are never sent from here.
- Every admin config section refuses a save with no stamp (409, `stampRequired`), a malformed one (400) and a stale one (409: reload, then save). `writeAppConfig` in `_shared/admin/write-config.ts` has no unconditional write. All sections share one `app_config.updated_at`, so a save in any section makes another open admin page's stamp stale.
- The page keeps the stamp each save returns. Admin Models chains its stamp: its models save hands the returned stamp to the Enricher save, and the page starts from the earlier of its two reads' stamps.
- A failed load shows the defaults, says so at the top and disables Save, so defaults never overwrite live values.

## Prompts are readable, not editable

Steps 2 Serp, 3 Links and 7 Description each carry a read-only disclosure naming the vendor (Perplexity Agent for the Scout and the Resolver, OpenAI for the Presentation) with the exact instructions and the per-place message template. `admin-config-get` ships them as `crenupPromptsMeta` from `_shared/enrich/crenup-prompts.ts`, which imports the same constants and builders the pipeline calls, so the console cannot drift from what the vendor receives. The two image prompts (analysis and sorting) are the only editable ones; an editable text prompt would need validation, versioning and an empty-prompt guard.

## Sourcing has no country fence

Google Places (New) needs no country: Text Search `regionCode` and Autocomplete `includedRegionCodes` are optional. An operator may pick a country by name on Multiple Places › On Google; Single Place › Find never sends one. A caller's lat/lng still biases Text Search and Autocomplete toward that pin. Which places may be added is Discovery's place rules ([Discovery](../discovery/README.md)); Google Search and Create apply them one ID at a time, and an ineligible ID fails its own row, never the batch.
