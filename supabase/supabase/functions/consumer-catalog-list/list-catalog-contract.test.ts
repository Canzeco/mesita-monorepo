// consumer-catalog-list, the Catalog pipeline (MESITA-2379, MESITA-2909,
// MESITA-2921): every Mesita place ranked by `selectCatalogPool`, no radius,
// the best 1000 kept; the client pages the list.
import { assert, assertEquals } from "jsr:@std/assert@1";

// The index refuses; the rank and fill live in catalog-list.ts (MESITA-5448).
const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url)) +
  await Deno.readTextFile(new URL("../_shared/discovery/catalog-list.ts", import.meta.url));

Deno.test("list-catalog: the Catalog's ranking — Proximity × Popularity, no exponents; the half distance is the operator's (MESITA-2722, MESITA-2909)", () => {
  assertEquals(src.includes("areaWeights"), false);
  // The engine reads the half distance from the blob; no caller override.
  assertEquals(src.includes("signals:"), false);
  assertEquals(src.includes("reachKm"), false);
  // Home's Nearby / Popular are gone: the guest's mode is never read.
  assertEquals(src.includes("readAreaMode("), false);
  assertEquals(src.includes("body.prefer"), false);
});

Deno.test("list-catalog: one pool from the shared engine", () => {
  assert(src.includes("selectCatalogPool<PoolRow>("));
  // No capped id-ordered read of its own: the pool walks every row.
  assertEquals(src.includes(".limit("), false);
  assertEquals(src.includes("POOL_CAP"), false);
  // Selected is read by no one (MESITA-2925).
  assertEquals(src.includes("selected"), false);
  assertEquals(src.includes("buildCatalogRails"), false);
  assert(src.includes('wire: "unified"'));
  // The answer names the page size and no radius (MESITA-2909, MESITA-2914).
  // A picked city names its circle (MESITA-6912); Nearby and Popular none.
  assert(src.includes('location: city ? { kind: "city", radiusKm: cityRadiusKm } : { kind: location.kind },'));
  assertEquals(src.includes("operatorRadiusKm"), false);
  assert(src.includes("pageSize: pool.summary.pageSize"));
  assertEquals(src.includes("googleCalls"), false);
  assertEquals(src.includes("mesitaLimit"), false);
  for (const gone of ["selectGooglePlaces", "selectMesitaSelected"]) {
    assertEquals(src.includes(gone), false, gone);
  }
  // No Google Nearby Search, no quota, no key (MESITA-2872).
  for (const gone of ["searchNearby", "areaQuota", "consumeQuota", "lookupOwned", "apiKey"]) {
    assertEquals(src.includes(gone), false, gone);
  }
});

Deno.test("list-catalog: Right Now, Universal and predicates are gone", () => {
  for (const gone of [
    "right-now-google",
    "rightNowGooglePlaces",
    "withGoogleRightNow",
    "rankCatalogRails",
    "readDeckPredicates",
    "applyDeckPredicates",
    "predicates",
  ]) {
    assertEquals(src.includes(gone), false, gone);
  }
});

Deno.test("list-catalog: no radius at all, the whole catalog; no guest review stop (MESITA-2909)", () => {
  assertEquals(src.includes("requestRadiusKm"), false);
  // The pool reads with no centre and no box (catalog-pool.test.ts pins it).
  // The one radius is a picked city's circle (MESITA-6912), read only with
  // rankMode "city" and ranked by the Map's SQL.
  assertEquals(src.replaceAll("radiusKm: cityRadiusKm", "").includes("radiusKm:"), false);
  assertEquals(src.includes("center: {"), false);
  assertEquals(src.includes("nearbyDecision.radiusKm"), false);
  assertEquals(src.includes("NEARBY_RADIUS_KM"), false);
  assertEquals(src.includes("guestReviewFloor"), false);
  assertEquals(src.includes("body.minReviews"), false);
});

Deno.test("list-catalog: Home never reads bounds into the location (MESITA-2500)", () => {
  // resolveAreaLocation takes no bounds (MESITA-2603) and, here, no radius.
  assert(src.includes("resolveAreaLocation(center, null)"));
  assertEquals(src.includes("body.bounds,"), false);
  assertEquals(src.includes("location.kind === \"area\" ? location.bounds"), false);
  // A bounds from an old build is only logged.
  assert(src.includes('event: "bounds_ignored"'));
});

Deno.test("the two card lists read no likers and no session, so no card can name a guest (MESITA-8234)", () => {
  const files = [
    "./index.ts",
    "../consumer-places-list/index.ts",
    "../_shared/discovery/catalog-list.ts",
    "../_shared/discovery/map-list.ts",
  ];
  for (const file of files) {
    const text = Deno.readTextFileSync(new URL(file, import.meta.url));
    for (const word of ["place_recent_likers", "place_like_preview", "place_activity", "classifyCaller", "withLikes"]) {
      assertEquals(text.includes(word), false, `${file}: ${word}`);
    }
  }
});

Deno.test("Social's three leftover answers read nothing, so they can name nobody (MESITA-8234)", () => {
  for (const fn of ["consumer-activity-list", "consumer-person-get", "consumer-person-report"]) {
    const text = Deno.readTextFileSync(new URL(`../${fn}/index.ts`, import.meta.url));
    for (const word of ["admin", ".from(", ".rpc(", "_shared/social/"]) {
      assertEquals(text.includes(word), false, `${fn}: ${word}`);
    }
  }
});
