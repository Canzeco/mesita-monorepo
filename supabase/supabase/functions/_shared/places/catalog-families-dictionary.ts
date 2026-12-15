// The dictionary: Google type (or leftover Mesita slug) → its families. The
// family list and its history are in catalog-families.ts.

import { CATALOG_FAMILIES, type FamilyKey } from "./catalog-families.ts";
import { NO_FAMILY_TYPES, RETIRED_RAIL_TYPES } from "./catalog-families-excluded.ts";

// The dictionary (MESITA-2834, rewritten by MESITA-2888): one row per
// in-scope Google category and per leftover Mesita slug, its families as a
// list. Order inside a row means nothing; `inOrder` hands every reader the
// catalog's family order.
const EXPLICIT: Record<string, readonly FamilyKey[]> = {
  // Coffee · Breakfast
  cafe: ["coffee", "breakfast"],
  coffee_shop: ["coffee", "breakfast"],
  cat_cafe: ["coffee"],
  dog_cafe: ["coffee"],
  tea_house: ["coffee"],
  board_game_cafe: ["coffee", "fun"],
  juice_shop: ["healthy", "coffee"],
  juice_bar: ["healthy", "coffee"],
  breakfast_restaurant: ["breakfast"],
  brunch_restaurant: ["brunch", "breakfast"],
  diner: ["breakfast", "american"],
  breakfast: ["breakfast"],
  brunch: ["brunch", "breakfast"],
  // Bakery · Dessert
  bagel_shop: ["breakfast", "quick_bite"],
  bakery: ["sweet", "breakfast"],
  pastry_shop: ["sweet", "breakfast"],
  donut_shop: ["sweet", "breakfast"],
  cake_shop: ["sweet"],
  dessert_restaurant: ["sweet"],
  dessert_shop: ["sweet"],
  ice_cream_shop: ["sweet"],
  ice_cream: ["sweet"],
  acai_shop: ["sweet", "healthy"],
  // Healthy
  salad_shop: ["healthy", "quick_bite"],
  salad: ["healthy", "quick_bite"],
  vegan_restaurant: ["healthy"],
  vegetarian_restaurant: ["healthy"],
  vegan: ["healthy"],
  vegetarian: ["healthy"],
  // Tacos · Mexican
  taco_restaurant: ["tacos", "quick_bite"],
  burrito_restaurant: ["tacos", "quick_bite"],
  taco: ["tacos", "quick_bite"],
  mexican_restaurant: ["tacos", "dinner"],
  tex_mex_restaurant: ["tacos", "dinner"],
  mexican: ["tacos", "dinner"],
  // Pizza · Italian
  pizza_restaurant: ["pizza", "italian"],
  pizza: ["pizza", "italian"],
  italian_restaurant: ["italian", "dinner"],
  italian: ["italian", "dinner"],
  // Burgers · Wings · Quick
  hamburger_restaurant: ["burgers", "quick_bite", "american", "dinner"],
  burger: ["burgers", "quick_bite", "american", "dinner"],
  chicken_restaurant: ["american", "quick_bite"],
  chicken_wings_restaurant: ["american"],
  sandwich_shop: ["quick_bite"],
  sandwich: ["quick_bite"],
  deli: ["quick_bite"],
  fast_food_restaurant: ["quick_bite"],
  fast_food: ["quick_bite"],
  hot_dog_restaurant: ["quick_bite"],
  snack_bar: ["quick_bite"],
  cafeteria: ["quick_bite"],
  food_truck: ["quick_bite"],
  food_hall: ["quick_bite"],
  fish_and_chips_restaurant: ["seafood", "quick_bite"],
  // Arabic: the Levant and the whole eastern shore
  kebab_shop: ["arabic", "quick_bite"],
  shawarma_restaurant: ["arabic", "quick_bite"],
  falafel_restaurant: ["arabic", "quick_bite"],
  gyro_restaurant: ["arabic", "quick_bite"],
  lebanese_restaurant: ["arabic", "dinner"],
  middle_eastern_restaurant: ["arabic", "dinner"],
  middle_eastern: ["arabic", "dinner"],
  moroccan_restaurant: ["arabic", "dinner"],
  persian_restaurant: ["arabic", "dinner"],
  halal_restaurant: ["arabic", "dinner"],
  turkish_restaurant: ["arabic", "dinner"],
  mediterranean_restaurant: ["arabic", "dinner"],
  mediterranean: ["arabic", "dinner"],
  greek_restaurant: ["arabic", "dinner"],
  greek: ["arabic", "dinner"],
  israeli_restaurant: ["arabic", "dinner"],
  // Sushi · Japanese
  sushi_restaurant: ["sushi", "japanese"],
  sushi: ["sushi", "japanese"],
  japanese_restaurant: ["japanese", "sushi", "dinner"],
  japanese: ["japanese", "sushi", "dinner"],
  japanese_curry_restaurant: ["japanese", "dinner"],
  japanese_izakaya_restaurant: ["japanese", "drinks", "dinner"],
  tonkatsu_restaurant: ["japanese", "dinner"],
  yakiniku_restaurant: ["japanese", "steak", "dinner"],
  yakitori_restaurant: ["japanese", "dinner"],
  ramen_restaurant: ["japanese"],
  ramen: ["japanese"],
  // Chinese · Asian · Indian
  chinese_restaurant: ["asian", "dinner"],
  cantonese_restaurant: ["asian", "dinner"],
  dim_sum_restaurant: ["asian", "dinner"],
  dumpling_restaurant: ["asian"],
  chinese_noodle_restaurant: ["asian"],
  hot_pot_restaurant: ["asian", "dinner"],
  taiwanese_restaurant: ["asian", "dinner"],
  chinese: ["asian", "dinner"],
  noodle_shop: ["asian"],
  korean_restaurant: ["asian", "dinner"],
  korean_barbecue_restaurant: ["asian", "steak", "dinner"],
  korean: ["asian", "dinner"],
  thai_restaurant: ["asian", "dinner"],
  thai: ["asian", "dinner"],
  vietnamese_restaurant: ["asian", "dinner"],
  vietnamese: ["asian", "dinner"],
  asian_restaurant: ["asian", "dinner"],
  asian_fusion_restaurant: ["asian", "dinner"],
  asian_fusion: ["asian", "dinner"],
  indonesian_restaurant: ["asian", "dinner"],
  malaysian_restaurant: ["asian", "dinner"],
  filipino_restaurant: ["asian", "dinner"],
  cambodian_restaurant: ["asian", "dinner"],
  burmese_restaurant: ["asian", "dinner"],
  tibetan_restaurant: ["asian", "dinner"],
  mongolian_barbecue_restaurant: ["asian", "steak", "dinner"],
  indian_restaurant: ["asian", "dinner"],
  north_indian_restaurant: ["asian", "dinner"],
  south_indian_restaurant: ["asian", "dinner"],
  pakistani_restaurant: ["asian", "dinner"],
  bangladeshi_restaurant: ["asian", "dinner"],
  sri_lankan_restaurant: ["asian", "dinner"],
  indian: ["asian", "dinner"],
  // Steak · Seafood
  steak_house: ["steak", "dinner"],
  barbecue_restaurant: ["steak", "dinner"],
  bbq: ["steak", "dinner"],
  argentinian_restaurant: ["steak", "dinner"],
  argentinian: ["steak", "dinner"],
  brazilian_restaurant: ["steak", "dinner"],
  brazilian: ["steak", "dinner"],
  seafood_restaurant: ["seafood", "dinner"],
  oyster_bar_restaurant: ["seafood", "dinner"],
  seafood: ["seafood", "dinner"],
  peruvian_restaurant: ["seafood", "dinner"],
  peruvian: ["seafood", "dinner"],
  // European
  french_restaurant: ["european", "dinner"],
  french: ["european", "dinner"],
  bistro: ["european", "dinner"],
  spanish_restaurant: ["european", "dinner"],
  spanish: ["european", "dinner"],
  tapas_restaurant: ["european", "dinner"],
  basque_restaurant: ["european", "dinner"],
  european_restaurant: ["european", "dinner"],
  german_restaurant: ["european", "drinks", "dinner"],
  bavarian_restaurant: ["european", "drinks", "dinner"],
  czech_restaurant: ["european", "drinks", "dinner"],
  austrian_restaurant: ["european", "dinner"],
  swiss_restaurant: ["european", "dinner"],
  belgian_restaurant: ["european", "dinner"],
  dutch_restaurant: ["european", "dinner"],
  danish_restaurant: ["european", "dinner"],
  scandinavian_restaurant: ["european", "dinner"],
  british_restaurant: ["european", "dinner"],
  irish_restaurant: ["european", "dinner"],
  polish_restaurant: ["european", "dinner"],
  hungarian_restaurant: ["european", "dinner"],
  romanian_restaurant: ["european", "dinner"],
  russian_restaurant: ["european", "dinner"],
  ukrainian_restaurant: ["european", "dinner"],
  eastern_european_restaurant: ["european", "dinner"],
  croatian_restaurant: ["european", "dinner"],
  portuguese_restaurant: ["european", "dinner"],
  fondue_restaurant: ["european", "dinner"],
  // American
  american_restaurant: ["american", "dinner"],
  american: ["american", "dinner"],
  bar_and_grill: ["restaurants", "drinks", "american"],
  southwestern_us_restaurant: ["american", "dinner"],
  soul_food_restaurant: ["american", "dinner"],
  cajun_restaurant: ["american", "dinner"],
  californian_restaurant: ["american", "dinner"],
  hawaiian_restaurant: ["american", "dinner"],
  // Dinner, the wide table · Fancy
  restaurant: ["restaurants"],
  fine_dining_restaurant: ["fancy", "dinner"],
  fine_dining: ["fancy", "dinner"],
  family_restaurant: ["restaurants"],
  buffet_restaurant: ["restaurants"],
  fusion_restaurant: ["restaurants"],
  soup_restaurant: ["restaurants"],
  western_restaurant: ["restaurants"],
  afghani_restaurant: ["restaurants"],
  african_restaurant: ["restaurants"],
  australian_restaurant: ["restaurants"],
  ethiopian_restaurant: ["restaurants"],
  latin_american_restaurant: ["restaurants"],
  south_american_restaurant: ["restaurants"],
  colombian_restaurant: ["restaurants"],
  chilean_restaurant: ["restaurants"],
  cuban_restaurant: ["restaurants"],
  caribbean_restaurant: ["restaurants"],
  // Bar · Sports · Hookah (Beer, Cocktails and Wine folded into Bar, MESITA-2930)
  bar: ["drinks"],
  pub: ["drinks"],
  irish_pub: ["drinks"],
  gastropub: ["drinks", "dinner"],
  brewpub: ["drinks", "dinner"],
  brewery: ["drinks"],
  beer_garden: ["drinks"],
  sports_bar: ["drinks"],
  cocktail_bar: ["drinks"],
  lounge_bar: ["drinks"],
  hookah_bar: ["drinks"],
  wine_bar: ["drinks"],
  winery: ["drinks"],
  billiards: ["drinks", "fun"],
  // Night · Club · Music
  night_club: ["night_out"],
  dance_hall: ["night_out"],
  karaoke: ["drinks", "night_out"],
  live_music_venue: ["night_out"],
  comedy_club: ["night_out"],
  // Fun: what a group does with its hands (back with MESITA-4588)
  bowling_alley: ["fun"],
  video_arcade: ["fun"],
  arcade: ["fun"],
  amusement_center: ["fun"],
  escape_room: ["fun"],
  laser_tag: ["fun"],
  axe_throwing: ["fun"],
  trampoline_park: ["fun"],
  go_karting_venue: ["fun"],
  go_kart: ["fun"],
  golf_course: ["fun"],
  indoor_golf_course: ["fun"],
  miniature_golf_course: ["fun"],
  mini_golf: ["fun"],
  adventure_sports_center: ["fun"],
  paintball_center: ["fun"],
  race_course: ["fun"],
  ice_skating_rink: ["fun"],
  water_park: ["fun"],
  amusement_park: ["fun"],
  roller_coaster: ["fun"],
  // Casino (MESITA-4588: "I CAN GET LOT OF EARLY DEALS FROM CASINOS")
  casino: ["casino"],
  // No family (MESITA-2382): a place, not a trip a guest picks.
  ...Object.fromEntries(NO_FAMILY_TYPES.map((t) => [t, ["undefined"] as const])),
  ...Object.fromEntries(RETIRED_RAIL_TYPES.map((t) => [t, ["undefined"] as const])),
  barbecue_area: ["undefined"],
  fishing_charter: ["undefined"],
  fishing_pier: ["undefined"],
  fishing_pond: ["undefined"],
  meal_delivery: ["undefined"],
  visitor_center: ["undefined"],
  wildlife_refuge: ["undefined"],
  banquet_hall: ["undefined"],
  community_center: ["undefined"],
  convention_center: ["undefined"],
  event_venue: ["undefined"],
  wedding_venue: ["undefined"],
  movie_rental: ["undefined"],
  undefined: ["undefined"],
};

const COARSE_FALLBACK: Record<string, FamilyKey> = {
  restaurants: "restaurants",
  bars_nightlife: "drinks",
  cafes_bakeries: "coffee",
  // Not social (MESITA-2468): an unlisted sport, fitness, wellness or
  // beauty type is not a trip Mesita lists either.
  sports_fitness: "undefined",
  wellness_beauty: "undefined",
  // An unlisted culture or experiences type is not a trip Mesita lists:
  // the rows above name every one that is (MESITA-2888).
  culture_arts: "undefined",
  experiences: "undefined",
  undefined: "undefined",
};

const ORDER = new Map(CATALOG_FAMILIES.map((f) => [f.slug, f.sort_order]));

function inOrder(keys: readonly FamilyKey[]): FamilyKey[] {
  return [...keys].sort((a, b) => (ORDER.get(a) ?? 99) - (ORDER.get(b) ?? 99));
}

/**
 * Families for one Google type, or one leftover Mesita slug that shares
 * the name. `coarse` is the old exclusive family, used only when this
 * slug has no explicit trip. Null coarse and no explicit row → empty,
 * so an unknown slug does not invent a rail.
 */
export function familiesForCatalogSlug(
  slug: string,
  coarse: string | null,
): FamilyKey[] {
  const explicit = EXPLICIT[slug];
  if (explicit) {
    // Every Google restaurant is Restaurants (MESITA-4820): a fact, not a row.
    return coarse === "restaurants" && !explicit.includes("undefined") &&
        !explicit.includes("restaurants")
      ? inOrder(["restaurants", ...explicit])
      : inOrder(explicit);
  }
  if (!coarse) return [];
  const fallback = COARSE_FALLBACK[coarse];
  return fallback ? [fallback] : [];
}
