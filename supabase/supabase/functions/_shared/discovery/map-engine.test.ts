import { assertEquals } from "jsr:@std/assert@1";
import { DISCOVERY_DEFAULTS } from "./discovery-config.ts";
import { GOOGLE_TYPE_SUPER } from "../integrations/google/google-type-super.ts";
import { familiesForGoogleType } from "./sourcing.ts";
import {
  evaluatePlaceForMap,
  listedClearsMapPopularity,
  primaryTypeClearsMapTypes,
} from "./map-engine.ts";

const MAP = DISCOVERY_DEFAULTS.map;


Deno.test("defaults admit everything above the floors", () => {
  assertEquals(
    listedClearsMapPopularity({
      google_stars_overall: null,
      google_review_count: null,
    }, MAP),
    true,
  );
});

Deno.test("minPopularity reads the Area pipeline's Popularity — unrated scores 0 (MESITA-2328)", () => {
  // (4.8 ÷ 5) × 200 ÷ (200 + 100) = 0.64 at the default K (MESITA-2347);
  // an unrated row scores 0, so any floor above 0 drops it.
  const high = { ...MAP, minPopularity: 0.6 };
  assertEquals(
    listedClearsMapPopularity({
      google_stars_overall: null,
      google_review_count: 0,
    }, high),
    false,
  );
  assertEquals(
    listedClearsMapPopularity({
      google_stars_overall: 4.8,
      google_review_count: 200,
    }, high),
    true,
  );
  assertEquals(
    listedClearsMapPopularity({
      google_stars_overall: null,
      google_review_count: null,
    }, { ...MAP, minPopularity: 0.01 }),
    false,
  );
  // The operator's K moves the score: 4.5★ × 100 is 0.9 × 100/(100+K) —
  // 0.45 at K = 100 (the default), 0.82 at K = 10 (MESITA-2347).
  assertEquals(
    listedClearsMapPopularity(
      { google_stars_overall: 4.5, google_review_count: 100 },
      { ...MAP, minPopularity: 0.8 },
    ),
    false,
  );
  assertEquals(
    listedClearsMapPopularity(
      { google_stars_overall: 4.5, google_review_count: 100 },
      { ...MAP, minPopularity: 0.8 },
      { halfReviews: 10 },
    ),
    true,
  );
});

Deno.test("evaluatePlaceForMap admits a dinner place when Dinner is on", () => {
  const ok = evaluatePlaceForMap(MAP, {
    primaryType: "thai_restaurant",
    rating: 4.2,
    reviewCount: 80,
  });
  assertEquals(ok.eligible, true);
});

Deno.test("evaluatePlaceForMap rejects spas and hotels (Spa left the catalog, MESITA-4571)", () => {
  const spa = evaluatePlaceForMap(MAP, {
    primaryType: "spa",
    rating: 4.8,
    reviewCount: 200,
  });
  assertEquals(spa.eligible, false);
  const hotel = evaluatePlaceForMap(MAP, {
    primaryType: "hotel",
    rating: 4.8,
    reviewCount: 200,
  });
  assertEquals(hotel.eligible, false);
});

Deno.test("evaluatePlaceForMap admits every family and still applies floors", () => {
  assertEquals(
    evaluatePlaceForMap(MAP, {
      primaryType: "night_club",
      rating: 4.5,
      reviewCount: 10,
    }).eligible,
    true,
  );
  assertEquals(
    evaluatePlaceForMap(MAP, {
      primaryType: "mexican_restaurant",
      rating: 4.5,
      reviewCount: 10,
    }).eligible,
    true,
  );
  const floored = { ...MAP, minRating: 4, minReviews: 50 };
  const low = evaluatePlaceForMap(floored, {
    primaryType: "restaurant",
    rating: 3.5,
    reviewCount: 200,
  });
  assertEquals(low.eligible, false);
  if (!low.eligible) assertEquals(low.code, "below_min_rating");
});

Deno.test("Map types admit F&B and bars, and drop spas and hotels (MESITA-4571)", () => {
  const admits = (category: string) => primaryTypeClearsMapTypes(category);
  assertEquals(
    ["thai_restaurant", "bar", "hotel", "spa", "undefined"].filter(admits),
    ["thai_restaurant", "bar"],
  );
});

// MESITA-2962: a guest's open minted "Hello Salon" because the category twin's
// ["undefined"] counted as a family. Create and Search share this gate.
Deno.test("Map types refuse every Undefined type: salons, gyms, parks", () => {
  const admits = (category: string) => primaryTypeClearsMapTypes(category);
  assertEquals(
    ["beauty_salon", "hair_salon", "nail_salon", "barber_shop", "gym", "massage", "park", "shopping_mall"]
      .filter(admits),
    [],
  );
  const salon = evaluatePlaceForMap(MAP, { primaryType: "beauty_salon", rating: 4.9, reviewCount: 500 });
  assertEquals(salon.eligible, false);
  if (!salon.eligible) assertEquals(salon.code, "family_not_eligible");
});

// MESITA-2974: one path. The batteries and the category twin are gone; the
// gate is the Google type map's family list, nothing else.
Deno.test("the gate is exactly the type map's families, for all 478 Table A types", () => {
  const types = Object.keys(GOOGLE_TYPE_SUPER);
  assertEquals(types.length, 478);
  for (const t of types) {
    assertEquals(primaryTypeClearsMapTypes(t), familiesForGoogleType(t).length > 0, t);
  }
  assertEquals(primaryTypeClearsMapTypes("undefined"), false);
  assertEquals(primaryTypeClearsMapTypes(null), false);
  assertEquals(primaryTypeClearsMapTypes("board_game_cafe"), true);
});

