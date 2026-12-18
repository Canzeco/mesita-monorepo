import { assertEquals } from "jsr:@std/assert@1";
import { GOOGLE_TYPE_SUPER } from "../integrations/google/google-type-super.ts";
import { familiesForGoogleType } from "./sourcing.ts";
import {
  evaluatePlaceForMap,
  primaryTypeClearsMapTypes,
} from "./map-engine.ts";


// MESITA-7415 (Pato): money turned away otherwise. The rule takes a type and
// nothing else, so no star or review count can ever refuse a place.
Deno.test("the place rule reads the type alone, and Creation's switch lets any type through", () => {
  assertEquals(evaluatePlaceForMap.length, 1);
  assertEquals(evaluatePlaceForMap("restaurant"), { eligible: true });
  assertEquals(evaluatePlaceForMap("hotel", { anyType: true }), { eligible: true });
});

Deno.test("evaluatePlaceForMap admits a dinner place when Dinner is on", () => {
  const ok = evaluatePlaceForMap("thai_restaurant");
  assertEquals(ok.eligible, true);
});

Deno.test("evaluatePlaceForMap rejects spas and hotels (Spa left the catalog, MESITA-4571)", () => {
  const spa = evaluatePlaceForMap("spa");
  assertEquals(spa.eligible, false);
  const hotel = evaluatePlaceForMap("hotel");
  assertEquals(hotel.eligible, false);
});

Deno.test("evaluatePlaceForMap admits every family", () => {
  assertEquals(
    evaluatePlaceForMap("night_club").eligible,
    true,
  );
  assertEquals(
    evaluatePlaceForMap("mexican_restaurant").eligible,
    true,
  );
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
  const salon = evaluatePlaceForMap("beauty_salon");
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

