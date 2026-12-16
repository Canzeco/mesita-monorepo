import { assertEquals } from "jsr:@std/assert@1";
import {
  DEFAULT_ENRICHMENT_CONFIG,
  loadEnrichmentConfigStrict,
  readEnrichmentConfig,
  normalizeEnrichmentConfig,
  stageFieldLimits,
} from "./enrichment-config.ts";

Deno.test("normalizeEnrichmentConfig: null/garbage falls back to the old scalar-column defaults", () => {
  assertEquals(normalizeEnrichmentConfig(null), DEFAULT_ENRICHMENT_CONFIG);
  assertEquals(normalizeEnrichmentConfig(undefined), DEFAULT_ENRICHMENT_CONFIG);
  assertEquals(normalizeEnrichmentConfig({}), DEFAULT_ENRICHMENT_CONFIG);
  assertEquals(normalizeEnrichmentConfig("nope"), DEFAULT_ENRICHMENT_CONFIG);
  assertEquals(normalizeEnrichmentConfig(42), DEFAULT_ENRICHMENT_CONFIG);
});

Deno.test("normalizeEnrichmentConfig: live-shaped blob round-trips", () => {
  const live = {
    enrichGatherGoogleImages: 10,
    enrichGatherInstagramDepth: 10,
    enrichImageVisionEnabled: true,
    enrichAnalyzeGoogleImages: 10,
    enrichAnalyzeInstagramImages: 10,
    enrichSaveTotalImages: 10,
    enrichSaveImagesToStorage: true,
    enrichImageAnalysisPrompt: "Describe this.",
    enrichImageSortingPrompt: "Rank these.",
    enrichPerplexityPreset: "pro-search",
    enrichDiscoverWebsiteN: 5,
    enrichDiscoverInstagramN: 7,
    enrichDiscoverFacebookN: 3,
    enrichDiscoverOpentableN: 3,
    enrichDiscoverUbereatsN: 3,
    enrichEveryViews: 300,
    updateFirstAfterViews: 20,
    updateEveryViews: 20,
    reviewsUpdateFirstAfterViews: 50,
    updateEnabled: true,
    reviewsUpdateEnabled: false,
    reviewsUpdateEveryViews: 50,
    enrichCreateOnOpenConsumer: true,
    enrichCreateOnOpenAdmin: false,
    enrichConsumerCreatesPerDay: 250,
    enrichAllowAnyGoogleCategory: false,
    enrichConsumerCreatePaid: false,
    enrichConsumerCreateStartsPerIpHour: 20,
    createFamiliesMax: 3,
    enrichFamiliesMax: 6,
    createPresentationMaxChars: 900,
    enrichPresentationMaxChars: 1800,
    createTagsMax: 8,
    enrichTagsMax: 15,
  };
  assertEquals(normalizeEnrichmentConfig(live), live);
});

Deno.test("normalizeEnrichmentConfig: guest creates per day is 1000 unless stored, clamped 1–10000 (MESITA-2376)", () => {
  assertEquals(DEFAULT_ENRICHMENT_CONFIG.enrichConsumerCreatesPerDay, 1000);
  assertEquals(normalizeEnrichmentConfig({}).enrichConsumerCreatesPerDay, 1000);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreatesPerDay: 0 }).enrichConsumerCreatesPerDay, 1);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreatesPerDay: 99999 }).enrichConsumerCreatesPerDay, 10000);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreatesPerDay: "x" }).enrichConsumerCreatesPerDay, 1000);
});

Deno.test("normalizeEnrichmentConfig: Create-on-open is one switch per app, on unless stored false (MESITA-2298)", () => {
  assertEquals(DEFAULT_ENRICHMENT_CONFIG.enrichCreateOnOpenConsumer, true);
  assertEquals(DEFAULT_ENRICHMENT_CONFIG.enrichCreateOnOpenAdmin, true);
  // An old blob without the keys keeps today's behavior: opens create.
  const old = normalizeEnrichmentConfig({ enrichEveryViews: 300 });
  assertEquals(old.enrichCreateOnOpenConsumer, true);
  assertEquals(old.enrichCreateOnOpenAdmin, true);
  // Only a stored `false` turns one off; garbage is not "off".
  const off = normalizeEnrichmentConfig({
    enrichCreateOnOpenConsumer: false,
    enrichCreateOnOpenAdmin: "no",
  });
  assertEquals(off.enrichCreateOnOpenConsumer, false);
  assertEquals(off.enrichCreateOnOpenAdmin, true);
});

Deno.test("normalizeEnrichmentConfig: out-of-range ints clamp to the old CHECKs", () => {
  const out = normalizeEnrichmentConfig({
    enrichGatherGoogleImages: 99,
    enrichGatherInstagramDepth: 0,
    enrichAnalyzeGoogleImages: 11,
    enrichAnalyzeInstagramImages: 31,
    enrichSaveTotalImages: 20,
    enrichDiscoverWebsiteN: 11,
  });
  assertEquals(out.enrichGatherGoogleImages, 10);
  assertEquals(out.enrichGatherInstagramDepth, 1);
  assertEquals(out.enrichAnalyzeGoogleImages, 10);
  assertEquals(out.enrichAnalyzeInstagramImages, 30);
  assertEquals(out.enrichSaveTotalImages, 10);
  assertEquals(out.enrichDiscoverWebsiteN, 10);
  // The retired first-after (MESITA-6926) is dropped, never read back.
  assertEquals("enrichRequestThreshold" in normalizeEnrichmentConfig({ enrichRequestThreshold: 5 }), false);
});

Deno.test("normalizeEnrichmentConfig: the search preset rejects an unknown string", () => {
  const out = normalizeEnrichmentConfig({
    enrichPerplexityPreset: "sonar",
  });
  assertEquals(out.enrichPerplexityPreset, "pro-search");
});

Deno.test("normalizeEnrichmentConfig: extra keys are dropped", () => {
  const out = normalizeEnrichmentConfig({
    enrichGatherGoogleImages: 4,
    leftoverScalar: 1,
    // Retired by MESITA-2144; the live row still carries it until step 2.
    atlasPerRunCostCapUsd: 1,
    // Retired by MESITA-7153: nothing read them.
    enrichGatherInstagramPosts: 4,
    enrichGatherReviews: 50,
    enrichSynthesisQuality: "efficient",
    enrichVisionQuality: "efficient",
    enrichConsumerCreatePriceCents: 250,
  });
  assertEquals(out.enrichGatherGoogleImages, 4);
  assertEquals("leftoverScalar" in out, false);
  assertEquals("atlasPerRunCostCapUsd" in out, false);
  assertEquals(Object.keys(out).sort(), Object.keys(DEFAULT_ENRICHMENT_CONFIG).sort());
});

Deno.test("a blob saved before first-after keeps its live Update schedule (MESITA-3934)", () => {
  const got = normalizeEnrichmentConfig({ updateEveryViews: 20, reviewsUpdateEveryViews: 80 });
  assertEquals(got.updateFirstAfterViews, 20);
  assertEquals(got.reviewsUpdateFirstAfterViews, 80);
});

// MESITA-4581: Atlas's field limits. A stored value outside the range clamps
// to it, so a bad save can never ask the Description step for more than the
// hard ceiling (7 families · 2000 characters · 20 tags).
Deno.test("field limits: defaults, clamped to the hard ceiling, one stage at a time", () => {
  const d = normalizeEnrichmentConfig({});
  assertEquals(stageFieldLimits(d, "create"), { families: 3, presentation: 1000, tags: 10 });
  assertEquals(stageFieldLimits(d, "enrich"), { families: 5, presentation: 2000, tags: 20 });
  const wild = normalizeEnrichmentConfig({
    createFamiliesMax: 99,
    enrichFamiliesMax: 0,
    createPresentationMaxChars: 50,
    enrichPresentationMaxChars: 99999,
    createTagsMax: -3,
    enrichTagsMax: 40,
  });
  assertEquals(stageFieldLimits(wild, "create"), { families: 7, presentation: 200, tags: 0 });
  assertEquals(stageFieldLimits(wild, "enrich"), { families: 1, presentation: 2000, tags: 20 });
});

Deno.test("normalizeEnrichmentConfig: paid adds default on, at 10 starts per IP hour, clamped (MESITA-5180)", () => {
  const d = normalizeEnrichmentConfig({});
  assertEquals(d.enrichConsumerCreatePaid, true);
  assertEquals(d.enrichConsumerCreateStartsPerIpHour, 10);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreatePaid: false }).enrichConsumerCreatePaid, false);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreateStartsPerIpHour: 0 }).enrichConsumerCreateStartsPerIpHour, 1);
  assertEquals(normalizeEnrichmentConfig({ enrichConsumerCreateStartsPerIpHour: 500 }).enrichConsumerCreateStartsPerIpHour, 100);
});

// Money and quota callers charge by this config: a failed read must not
// quietly answer with code defaults.
function configClient(result: { data: unknown; error: { message: string } | null }) {
  const query = { select: () => query, eq: () => query, maybeSingle: () => Promise.resolve(result) };
  return { from: () => query } as never;
}

Deno.test("a failed enrichment_config read is an error, and the strict load throws", async () => {
  const failing = configClient({ data: null, error: { message: "connection reset" } });
  assertEquals(await readEnrichmentConfig(failing), { ok: false, error: "connection reset" });
  let threw = false;
  try {
    await loadEnrichmentConfigStrict(failing);
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

Deno.test("a missing enrichment_config row reads as the defaults", async () => {
  const out = await readEnrichmentConfig(configClient({ data: null, error: null }));
  assertEquals(out, { ok: true, config: DEFAULT_ENRICHMENT_CONFIG });
});

// The database refuses a whole save when its CHECK demands a key the code no
// longer stores (MESITA-7153: every Creation save was refused that way).
Deno.test("the enrichment_config CHECK demands only keys a save writes", async () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) files.push(f.name);
  let check = "";
  for (const name of files.sort()) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    check = sql.match(/add constraint app_config_enrichment_config_check check \(([\s\S]*?)\n {2}\);/)?.[1] ?? check;
  }
  const demanded = [...new Set([...check.matchAll(/enrichment_config->>?'(\w+)'/g)].map((m) => m[1]))];
  assertEquals(demanded.length > 10, true, "the CHECK was not found");
  assertEquals(demanded.filter((k) => !(k in DEFAULT_ENRICHMENT_CONFIG)), []);
});
