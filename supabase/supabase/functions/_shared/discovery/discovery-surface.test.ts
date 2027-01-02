// The Discovery model (MESITA-2327) against itself and against the call
// sites: three sources, three pipelines, two signals, two gates, and no
// relationship the engines do not have.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  DISCOVERY_GATES,
  DISCOVERY_PIPELINES,
  DISCOVERY_SIGNALS,
  DISCOVERY_SOURCES,
  pipelinesUsingGate,
  pipelinesUsingSignal,
  pipelinesUsingSource,
  sourceProvides,
  sourcesFeedingSignal,
} from "./discovery-surface.ts";
import { SCREEN_RADIUS_KM_MIN } from "./area-pipeline.ts";

const root = new URL("../../../", import.meta.url);
const text = (rel: string) => Deno.readTextFile(new URL(rel, root));

Deno.test("the model is Pato's: three sources (Google Nearby gone, MESITA-2872), Name · Map · Catalog, two signals (Name gone, MESITA-2896; Description with Memo, MESITA-8237), two gates", () => {
  assertEquals(DISCOVERY_SOURCES.map((s) => s.label), [
    "Google Autocomplete",
    "Google Text Search",
    "Mesita Places Search",
  ]);
  assertEquals(DISCOVERY_PIPELINES.map((p) => p.label), ["Name", "Map", "Catalog"]);
  assertEquals(DISCOVERY_SIGNALS.map((s) => s.label), ["Proximity", "Google"]);
  assertEquals(DISCOVERY_GATES.map((g) => g.label), ["Family", "Radius"]);
  // Both read Proximity since every feed has a Distance number (MESITA-7432);
  // only the Map gates on a radius (MESITA-2909).
  assertEquals(pipelinesUsingSignal("proximity"), ["map", "catalog"]);
  assertEquals(pipelinesUsingSignal("popularity"), ["map", "catalog"]);
  assertEquals(pipelinesUsingGate("radius"), ["map"]);
  assertEquals(pipelinesUsingGate("family"), ["map", "catalog"]);
});

Deno.test("collections and a chat are not pipelines, callers or sources", () => {
  const labels = DISCOVERY_PIPELINES.map((p) => p.label.toLowerCase());
  for (const notAPipeline of ["favorites", "chat", "search"]) {
    assertEquals(labels.some((l) => l.includes(notAPipeline)), false, notAPipeline);
  }
  assertEquals(DISCOVERY_PIPELINES.some((p) => p.callers.some((c) => /chat/i.test(c))), false);
  assertEquals(DISCOVERY_SOURCES.some((s) => /chat|exa|perplexity|provider/i.test(s.label)), false);
});

Deno.test("every pipeline signal is fed by one of its own sources (derived from fields)", () => {
  for (const p of DISCOVERY_PIPELINES) {
    for (const sig of p.signals) {
      assert(sourcesFeedingSignal(p.key, sig).length > 0, `${p.key}/${sig}`);
    }
  }
  assertEquals(sourcesFeedingSignal("catalog", "proximity"), ["mesita_places"]);
  // Name is Google's two sources in Google's order: no signal (MESITA-2896).
  assertEquals(DISCOVERY_PIPELINES.find((p) => p.key === "name")?.signals, []);
  // Autocomplete answers with no coordinates, so it can never feed Proximity.
  assertEquals(sourceProvides("google_autocomplete", ["coordinates"]), false);
});

Deno.test("every gate pushdown names a source that provides the gate's field", () => {
  for (const g of DISCOVERY_GATES) {
    for (const s of g.pushdown) assert(sourceProvides(s, g.requires), `${g.key}/${s}`);
  }
  assertEquals(pipelinesUsingSource("mesita_places"), ["map", "catalog"]);
});

Deno.test("the call sites match the model", async () => {
  const name = await text("functions/_shared/discovery/name-pipeline.ts") +
    await text("functions/_shared/discovery/name-pipeline-google.ts") +
    await text("functions/_shared/discovery/name-stamp.ts") +
    await text("functions/_shared/discovery/name-lane.ts") +
    await text("functions/_shared/discovery/name-request.ts") +
    await text("functions/_shared/discovery/name-search.ts");
  const area = await text("functions/_shared/discovery/area-pipeline.ts") +
    await text("functions/_shared/discovery/area-pool-shape.ts") +
    await text("functions/_shared/discovery/area-read.ts") +
    await text("functions/_shared/discovery/rank-lanes-sql.ts") +
    await text("functions/_shared/discovery/catalog-pool.ts");
  const map = await text("functions/consumer-places-list/index.ts") +
    await text("functions/_shared/discovery/map-list.ts");
  const feed = await text("functions/consumer-catalog-list/index.ts") +
    await text("functions/_shared/discovery/catalog-list.ts");

  // Name: Autocomplete · Text Search, Google's order; no Mesita name lane
  // (MESITA-2896).
  assert(name.includes("fetchAutocomplete") && name.includes("fetchTextSearch"));
  assertEquals(/fetchEmbedPool|rankMesitaByName/.test(name), false);
  // Map and Catalog (Area until MESITA-2909): Mesita Places only, one engine; both EFs are its
  // views. No Google Nearby anywhere (MESITA-2872).
  assert(area.includes("mesitaPoolQuery") && area.includes("rankArea"));
  assert(map.includes("selectMapPool") && feed.includes("selectCatalogPool"));
  for (const src of [name, area, map, feed]) {
    assertEquals(/searchNearby|areaQuota/.test(src), false);
  }
  // The Area's views hold no Google key at all.
  assertEquals(/readGooglePlacesKey/.test(area + map + feed), false);
  assertEquals(/selectGooglePlaces|selectMesitaSelected/.test(map + feed), false);
  // No weights on Area: the blend and the lineup are gone from it.
  assertEquals(/rankByBlend|weightsForMode|mapLineupWeights|catalogScore/.test(area), false);
});

// ── MESITA-2338: every definition the spec asks for, and honest relations ──

Deno.test("every signal states computation, cost, missing data and normalization", () => {
  for (const sig of DISCOVERY_SIGNALS) {
    assert(sig.requires.length > 0, sig.key);
    assert(sig.query.length > 0, sig.key);
    assert(["runtime", "precomputed", "hybrid"].includes(sig.computation), sig.key);
    assert(sig.cost.length > 0 && sig.missing.length > 0 && sig.normalization.length > 0, sig.key);
    assert(pipelinesUsingSignal(sig.key).length > 0, sig.key);
  }
});

Deno.test("a source a pipeline keeps in its own order is one of its sources and feeds nothing", () => {
  for (const p of DISCOVERY_PIPELINES) {
    for (const s of p.keepsOrder) {
      assert(p.sources.includes(s), `${p.key}/${s}`);
      for (const sig of p.signals) {
        assertEquals(sourcesFeedingSignal(p.key, sig).includes(s), false, `${p.key}/${s}/${sig}`);
      }
    }
  }
});

Deno.test("every pipeline discloses its always-on rules; the Name type rule is one of them", () => {
  for (const p of DISCOVERY_PIPELINES) assert(p.rules.length > 0, p.key);
  const name = DISCOVERY_PIPELINES.find((p) => p.key === "name")!;
  assert(name.rules.some((r) => r.includes("Google type")));
  assertEquals(name.gates.length, 0);
});

Deno.test("Name, Map and Catalog are live (MESITA-2345)", () => {
  assertEquals(DISCOVERY_PIPELINES.every((p) => p.live), true);
});

// ── MESITA-2379: one pool; MESITA-2872: two Mesita sources;
//    MESITA-2925: Premier is the factor, never a signal ──────────────────

Deno.test("Map: Family and Radius gate, Google × the Premier factor (MESITA-2909, MESITA-2925)", () => {
  const map = DISCOVERY_PIPELINES.find((p) => p.key === "map")!;
  assertEquals(map.gates, ["family", "radius"]);
  assertEquals(map.signals, ["proximity", "popularity"]);
  assertEquals(map.factors.length, 1);
  assert(map.factors[0].startsWith("Premier (MESITA-2925)"));
  assertEquals(JSON.stringify(map).includes("rectangle"), false);
});

Deno.test("Catalog: Family only, Proximity × Google × the Premier factor (MESITA-2909, MESITA-2925)", () => {
  const catalog = DISCOVERY_PIPELINES.find((p) => p.key === "catalog")!;
  assertEquals(catalog.gates, ["family"]);
  assertEquals(catalog.signals, ["proximity", "popularity"]);
  for (const p of [catalog, DISCOVERY_PIPELINES.find((x) => x.key === "map")!]) {
    for (const stale of ["scope", "subset", "rail", "Mesita Proximity", "Distance penalty"]) {
      assertEquals(JSON.stringify(p).includes(stale), false, stale);
    }
  }
});

// MESITA-2603: Territory is gone from the model, and every fixed number the
// Area rules state is the engine's own constant, so the page cannot drift.
Deno.test("Area: no Territory anywhere in the model; the rules' numbers are the engine's", () => {
  const model = JSON.stringify({ DISCOVERY_GATES, DISCOVERY_PIPELINES, DISCOVERY_SIGNALS, DISCOVERY_SOURCES });
  assertEquals(model.toLowerCase().includes("territory\""), false);
  assertEquals(DISCOVERY_GATES.map((g) => g.key), ["family", "radius"]);
  const rules = DISCOVERY_PIPELINES.find((p) => p.key === "map")!.rules.join(" ");
  const facts = [
    "the Map calls no Google",
    `at least ${SCREEN_RADIUS_KM_MIN} km and has no ceiling`,
    // The Map ranks its box in SQL, no row cap (MESITA-6206).
    "every ready place in the radius box in one SQL call, map_rank_lanes, with no row cap",
  ];
  for (const f of facts) assert(rules.includes(f), f);
  // Home ranks every place in SQL, no cap, and gets the whole order
  // (MESITA-3057, MESITA-3059).
  const catalog = DISCOVERY_PIPELINES.find((p) => p.key === "catalog")!.rules.join(" ");
  assert(catalog.includes("no row cap"));
  assertEquals(catalog.includes("up to 10,000"), false);
  assert(catalog.includes("hands Home the whole order"));
});

