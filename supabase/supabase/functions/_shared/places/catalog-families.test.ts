import { assertEquals } from "jsr:@std/assert@1";
import { familyChips } from "./catalog-families.ts";
import { NO_FAMILY_TYPES, RETIRED_RAIL_TYPES } from "./catalog-families-excluded.ts";
import { placeFamilies, familiesForGoogleType } from "../discovery/sourcing.ts";
import { GOOGLE_TYPE_SUPER } from "../integrations/google/google-type-super.ts";

Deno.test("not social: no gym, court, studio, salon or barber sits in a family (MESITA-2468, kept by MESITA-2888)", () => {
  for (const t of NO_FAMILY_TYPES) {
    assertEquals(familiesForGoogleType(t), [], t);
  }
  // No unlisted sport, wellness, culture or experiences type falls back onto
  // a rail: every one that is a rail has its own row.
  for (const [slug, coarse] of Object.entries(GOOGLE_TYPE_SUPER)) {
    if (!["sports_fitness", "wellness_beauty", "culture_arts", "experiences"].includes(coarse)) continue;
    const families = familiesForGoogleType(slug);
    if (families.length === 0) continue;
    assertEquals(families.includes("undefined" as never), false, slug);
  }
});

Deno.test("the retired rails hold no Google type (MESITA-4571, MESITA-4588)", () => {
  for (const t of RETIRED_RAIL_TYPES) {
    assertEquals(familiesForGoogleType(t), [], t);
  }
  const gone = ["family", "karaoke", "sports", "hookah", "cinema", "spa", "tourist", "go_out"];
  const stillThere = Object.keys(GOOGLE_TYPE_SUPER).filter((t) =>
    (familiesForGoogleType(t) as string[]).some((f) => gone.includes(f))
  );
  assertEquals(stillThere, []);
  // What stays a trip keeps its food and drink rails.
  assertEquals(familiesForGoogleType("family_restaurant"), ["restaurants"]);
  assertEquals(familiesForGoogleType("karaoke"), ["drinks", "night_out"]);
  assertEquals(familiesForGoogleType("comedy_club"), ["night_out"]);
  // Fun and Casino replaced Sports and Hookah (MESITA-4588).
  assertEquals(familiesForGoogleType("billiards"), ["drinks", "fun"]);
  assertEquals(familiesForGoogleType("board_game_cafe"), ["coffee", "fun"]);
  assertEquals(familiesForGoogleType("bowling_alley"), ["fun"]);
  assertEquals(familiesForGoogleType("casino"), ["casino"]);
  assertEquals(familiesForGoogleType("sports_bar"), ["drinks"]);
  assertEquals(familiesForGoogleType("hookah_bar"), ["drinks"]);
});

Deno.test("sixteen rails folded into their parent (MESITA-2888)", () => {
  assertEquals(familiesForGoogleType("brunch_restaurant"), ["restaurants", "breakfast", "brunch"]);
  assertEquals(familiesForGoogleType("ice_cream_shop"), ["sweet"]);
  assertEquals(familiesForGoogleType("vegan_restaurant"), ["restaurants", "healthy"]);
  assertEquals(familiesForGoogleType("sandwich_shop"), ["restaurants", "quick_bite"]);
  assertEquals(familiesForGoogleType("chicken_wings_restaurant"), ["restaurants", "american"]);
  assertEquals(familiesForGoogleType("kebab_shop"), ["restaurants", "quick_bite", "arabic"]);
  assertEquals(familiesForGoogleType("barbecue_restaurant"), ["restaurants", "dinner", "steak"]);
  assertEquals(familiesForGoogleType("ramen_restaurant"), ["restaurants", "japanese"]);
  assertEquals(familiesForGoogleType("dumpling_restaurant"), ["restaurants", "asian"]);
  assertEquals(familiesForGoogleType("korean_restaurant"), ["restaurants", "dinner", "asian"]);
  assertEquals(familiesForGoogleType("thai_restaurant"), ["restaurants", "dinner", "asian"]);
  assertEquals(familiesForGoogleType("greek_restaurant"), ["restaurants", "dinner", "arabic"]);
  assertEquals(familiesForGoogleType("spanish_restaurant"), ["restaurants", "dinner", "european"]);
  assertEquals(familiesForGoogleType("french_restaurant"), ["restaurants", "dinner", "european"]);
  assertEquals(familiesForGoogleType("latin_american_restaurant"), ["restaurants"]);
  assertEquals(familiesForGoogleType("argentinian_restaurant"), ["restaurants", "dinner", "steak"]);
});

Deno.test("a place's families are every family of its categories, none primary (MESITA-2808)", () => {
  // Order means nothing: the result is always in the catalog's family order.
  assertEquals(placeFamilies("pizza_restaurant", ["pizza_restaurant", "italian_restaurant", "restaurant", "food"]), [
    "restaurants",
    "dinner",
    "italian",
    "pizza",
  ]);
  assertEquals(
    placeFamilies("cafe", ["cafe", "bakery", "bar", "ice_cream_shop"]),
    ["coffee", "drinks", "breakfast", "sweet"],
  );
  // The bare `restaurant` umbrella adds nothing.
  assertEquals(placeFamilies("breakfast_restaurant", ["breakfast_restaurant", "restaurant"]), ["restaurants", "breakfast"]);
  // A primary type in no family: no families at all.
  assertEquals(placeFamilies("gas_station", ["gas_station", "cafe"]), []);
  assertEquals(placeFamilies(null, ["cafe"]), []);
});

Deno.test("the Families box: Undefined is no family, so no families draws no box (MESITA-2954)", () => {
  // The profiles view reads an empty list as ['undefined'].
  assertEquals(familyChips(["undefined"]), []);
  assertEquals(familyChips([]), []);
  assertEquals(familyChips(null), []);
  assertEquals(familyChips(["undefined", "coffee"]).map((f) => f.key), ["coffee"]);
});
