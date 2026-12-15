// Shared Enricher place field limits — enforced by the Enricher, the create
// door and business-place-update, and shipped to the Place editor on the one
// profile read, business-place-get (fieldLimits: the whole set, with
// description, tagsPerPlace, familiesPerPlace and photos following the
// Edition settings, edition-config.ts editorFieldLimits).

export const ENRICH_FIELD_LIMITS = {
  placeName: { max: 80 },
  // The Presentation ceiling, one number everywhere: the Enricher's synthesis
  // slice (ENRICH_DESCRIPTION_MAX reads this), Render's Google fallback, and
  // the Place editor (business-place-update). 2000 characters (MESITA-2739).
  description: { max: 2000 },
  // The Semantic Summary that OpenAI embeds (places.embedding_source_text) —
  // NOT the Presentation. One of the three enrichment texts, and the only one
  // the INDEX reads (`_shared/enrich/crenup-ladder.ts`). Words, enforced at word
  // boundaries in place-embeddings.ts (never a mid-word char slice).
  embeddingSourceText: { max: 60 },
  // The Enricher writes up to the configured limit (enrichTagsMax); the editor allows up to 20.
  tagsPerPlace: { max: 20 },
  // Mesita Families per place: the Description step picks up to the configured
  // limit (enrichFamiliesMax, 1–7) and the Basics editor allows up to 7. The taxonomy trigger
  // refuses an eighth, so this number and the trigger's literal are one.
  familiesPerPlace: { max: 7 },
  tagSlugLength: { max: 40 },
  // Mirrors app_config.enrichment_config.enrichSaveTotalImages (1–10; DB CHECK 0–10). Set
  // through the `enricher` config section, which is the only writer left now
  // that the admin Enrichment page renders no knobs. Lowering this number is
  // what lowers the server validator too — _shared/admin/config-section-enricher.ts
  // derives SAVE_TOTAL_IMAGES_MAX from it rather than restating it. The
  // storage mirror (store-place-images.ts mirrorPlacePhotos) separately copies
  // at most 10 URLs per call — the two are not the same knob.
  photos: { max: 10 },
  // Hard Apify scrape ceiling (EF wall-clock + cost). Live gather count is
  // fixed at 100 (MESITA-3939; no knob sets it); this is the profile-spec
  // max the pipeline may never exceed.
  googleReviews: { max: 100 },
} as const;
