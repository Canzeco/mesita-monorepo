// The guest catalog is these twenty-five families. Undefined is the leftover
// and is not a rail. A type may sit in several families: a list, never a
// primary and a secondary (MESITA-2808).
//
// THE OFFICIAL TWENTY-FIVE (MESITA-4820, Pato 2026-11-23: "write the 25
// families, the new official mesita families"): the kinds of place first
// (Restaurants, Coffee, Bar — "the main value is restaurants coffees and
// bars"), then the time of day (Breakfast, Brunch, Dinner), then the mood,
// then going out (Club, Fun, Casino). Restaurants is a FACT: the main Google
// category is a restaurant (`isRestaurantType`); it is added in code, beside
// the model's picks. Mexican is gone (a third of Monterrey: it filtered
// nothing), Wings is American, Night keeps its key `night_out` and reads
// Club: lounges, cocktail and hookah bars are Bar. "Restaurants" is the one
// label past nine letters. Every paragraph below that names Mexican, Wings
// or Night as a rail is history.
//
// TWENTY-FIVE (MESITA-4818, Pato 2026-11-23: "Think deeply. Compress list
// into 25 families"). Live counts on 265 places picked the five thinnest
// rails, each with a parent a guest already browses: Club (3 places) and
// Music (1) fold into Night — one rail for everything after dinner; Chinese
// (3) and Indian (3) fold into Asian — every Asian cuisine but Japanese;
// Bakery (1) folds into Dessert — a bakery is a counter more than a table.
// Sushi, Pizza, Burgers and Wings stay: each is a craving a guest names. Fun
// and Casino stay: the early-deals call of MESITA-4588. Stored lists were
// re-keyed to the parent in the same migration. Every paragraph below that
// names Club, Music, Chinese, Indian or Bakery as a rail is history.
//
// THIRTY (MESITA-4571, Pato 2026-11-21: "I WANT ONLY 30 FAMILIES. COMPRESS
// THE LIST OR REMOVE ITEMS.", then "think what makes sense for mesita"). A
// Mesita place is a table: a guest sits, orders and pays a bill, which is
// what Reservations and Prepayments need, and every live place was a
// restaurant, a café or a bar. So Family, Karaoke, Fun, Cinema, Casino, Spa
// and Tourism are gone — none carried a live place, and all but Karaoke sell
// tickets, lanes or treatments. Sports (sports bars) and Hookah (lounges)
// stayed — until MESITA-4588 (Pato, the same day: "ADD CASINOS … I CAN GET
// LOT OF EARLY DEALS FROM CASINOS. REMOVE HOOHAK", "CHANGE SPORTS FOR FUN"):
// Fun and Casino took their slots, an exception to the table rule because
// those venues sell early deals; a sports bar is Bar, a hookah bar Bar and
// Night. A karaoke bar is Bar and Night, a comedy club Night.
// The Google types that are not tables (and are not Fun or a casino) sit in
// no family now (`RETIRED_RAIL_TYPES`). Every paragraph below that names one of the seven,
// or a stadium, a concert hall or a spa as a rail, is history.
//
// THIRTY-SEVEN before that (MESITA-2930, Pato 2026-10-27: "Fold Beer, Cocktails and
// Wine into Bar. Keep Sports and Hookah."): `drinks` (Bar) absorbs the three.
//
// FORTY before that (MESITA-2888, Pato 2026-10-27: "do the list 40 items long. try as
// cover as much area as possible. i don't care if there are a bit overlaps",
// "we can add more type of businesses, not only restaurants", "for example
// top golf??? … Maybe add the experience family", "rethink all the 40
// families" → "Great. Its okey."). The fifty of MESITA-2834 fold sixteen
// narrow food rails into their parent (Brunch → Breakfast, Gelato → Dessert,
// Vegan → Healthy, Sandwich → Quick, Wings → Chicken, Kebab → Arabic, BBQ →
// Steak, Ramen → Japanese, Noodles and Dumpling → Chinese, Korean and Thai →
// Asian, Greek → Arabic, Spanish and French → European, Latin → Dinner) and
// six rails join past the table: Family, Fun, Cinema, Casino, Spa, Tourist.
// The order is a day arc — coffee to tourist — morning, anytime, dinner,
// drinks, night, out; Monterrey's favorites first inside a phase.
//
// ONE WORD (MESITA-2760, Pato 2026-10-25: "families must be one-word long"),
// AND A SHORT ONE (MESITA-2841, Pato 2026-10-26: "make word shorter"): every
// label is one word of at most nine letters, the widest Home's column draws
// on one line; stored keys never follow a label (`quick_bite` reads Quick,
// `sweet` Dessert, `chicken` Wings, `drinks` Bar, `night_out` Night,
// `nightclub` Club).
//
// A DICTIONARY, NOT A MODEL (MESITA-2834, Pato 2026-10-26: "Mesita Families
// (not editable, directly infered with dictionary based on canonic google
// categories)"): this map turns Google categories into families. It no longer
// decides a Mesita place's families: the Description step's model picks them
// (MESITA-2891, families-infer.ts), an editor may change them, and readPlaces
// (place-read.ts) answers the stored list. The map still says which Google
// types are Mesita places (map-engine.ts), which are Restaurants, what the
// Description prompt's hint names, and the families of a Google-only card.
//
// SCOPE (MESITA-2888 reverses MESITA-2438's OpenTable scope and MESITA-2468's
// "no spas"): attractions, fun venues, cinemas, casinos, spas and the sights
// a visitor sees are rails now. What still sits in NO family is the not-social
// rest — gyms, courts, studios, salons, barbers, tattoo — and every hotel,
// shop, office, service and transit stop (`NO_FAMILY_TYPES`, MESITA-2382).
// MESITA-2962 narrowed the sights to ones somebody runs (museums, galleries,
// attractions, zoos): parks, plazas, monuments, beaches and malls sit in no
// family again, with massage, yoga, pools and the sweet and tea shops.
// Sports is sports bars — watching the game at a table (stadiums left with
// MESITA-4571); a gym is
// not.
//
// ONE NIGHT RAIL (MESITA-2486, Pato 2026-10-19: "merge"): Go out folded
// into Night out (now labelled Night). Nightclub, Karaoke, Music and Hookah
// are the sharper night rails inside it (MESITA-2834); Fun holds what a
// group does with its hands — bowling, arcades, karts, escape rooms,
// billiards, Topgolf (MESITA-2888).
//
// A LIST, NOT A RANK (MESITA-2808, Pato 2026-10-26: "one category maps to
// families, but not like primary families nor secondary families, just a
// list of families"). Each Google category has its own emoji, so no family
// has to stand for it. A row below names a type's families; their order
// means nothing and every reader gets them in the catalog's family order.
// A Google-only card's families are every family of its categories
// (`placeFamilies` in sourcing.ts); a Mesita place's are its stored list.
//
// A Google type sits on a family only when that rail is a different trip.
// A pizzeria is Pizza and Italian; a taqueria is Tacos, Mexican and Quick.
// Dinner is the wide table, worn by every sit-down cuisine. Arabic is what
// Monterrey calls the Levant ("comida árabe"), and the whole Mediterranean
// shore east of Italy sits there too (MESITA-2888).
//
// Many Google categories sit in NO family, and that is the right answer, not
// a gap: a mechanic, a church, a hotel, a gym, a supermarket. They are stored
// as `undefined`, never shown on a guest surface, and never forced onto the
// nearest rail (MESITA-2382).

export const CATALOG_FAMILY_SLUGS = [
  "restaurants",
  "coffee",
  "drinks",
  "breakfast",
  "brunch",
  "dinner",
  "quick_bite",
  "tacos",
  "seafood",
  "asian",
  "european",
  "fancy",
  "steak",
  "japanese",
  "american",
  "healthy",
  "italian",
  "sushi",
  "pizza",
  "burgers",
  "arabic",
  "sweet",
  "night_out",
  "fun",
  "casino",
] as const;

type CatalogFamilySlug = (typeof CATALOG_FAMILY_SLUGS)[number];
export type FamilyKey = CatalogFamilySlug | "undefined";

export const CATALOG_FAMILIES: readonly {
  slug: FamilyKey;
  label: string;
  emoji: string;
  sort_order: number;
}[] = [
  { slug: "restaurants", label: "Restaurants", emoji: "🍽️", sort_order: 1 },
  { slug: "coffee", label: "Coffee", emoji: "☕", sort_order: 2 },
  { slug: "drinks", label: "Bar", emoji: "🍻", sort_order: 3 },
  { slug: "breakfast", label: "Breakfast", emoji: "🍳", sort_order: 4 },
  { slug: "brunch", label: "Brunch", emoji: "🥞", sort_order: 5 },
  { slug: "dinner", label: "Dinner", emoji: "🌙", sort_order: 6 },
  { slug: "quick_bite", label: "Quick", emoji: "⚡", sort_order: 7 },
  { slug: "tacos", label: "Tacos", emoji: "🌮", sort_order: 8 },
  { slug: "seafood", label: "Seafood", emoji: "🦐", sort_order: 9 },
  { slug: "asian", label: "Asian", emoji: "🍥", sort_order: 10 },
  { slug: "european", label: "European", emoji: "🥨", sort_order: 11 },
  { slug: "fancy", label: "Fancy", emoji: "🥂", sort_order: 12 },
  { slug: "steak", label: "Steak", emoji: "🥩", sort_order: 13 },
  { slug: "japanese", label: "Japanese", emoji: "🍱", sort_order: 14 },
  { slug: "american", label: "American", emoji: "🍟", sort_order: 15 },
  { slug: "healthy", label: "Healthy", emoji: "🥗", sort_order: 16 },
  { slug: "italian", label: "Italian", emoji: "🍝", sort_order: 17 },
  { slug: "sushi", label: "Sushi", emoji: "🍣", sort_order: 18 },
  { slug: "pizza", label: "Pizza", emoji: "🍕", sort_order: 19 },
  { slug: "burgers", label: "Burgers", emoji: "🍔", sort_order: 20 },
  { slug: "arabic", label: "Arabic", emoji: "🧆", sort_order: 21 },
  { slug: "sweet", label: "Dessert", emoji: "🍰", sort_order: 22 },
  { slug: "night_out", label: "Club", emoji: "🪩", sort_order: 23 },
  { slug: "fun", label: "Fun", emoji: "🎯", sort_order: 24 },
  { slug: "casino", label: "Casino", emoji: "🎰", sort_order: 25 },
  { slug: "undefined", label: "Undefined", emoji: "·", sort_order: 999 },
];

/**
 * The place screen's Mesita Families box (Pato, MESITA-2924: "add a new
 * section in overview above mesita tags where you call it Mesita Families"):
 * a place's family keys as the chips the box draws, label and emoji from
 * CATALOG_FAMILIES, in family (day-arc) order. Unknown keys and Undefined
 * drop; no families is an empty list (no box). `readPlaces` answers an
 * empty list as `['undefined']`, so Undefined must drop here (MESITA-2954:
 * "IF NO FAMILIES, THEN DON'T SHOW THE BOX").
 */
export function familyChips(
  keys: unknown,
): Array<{ key: CatalogFamilySlug; label: string; emoji: string }> {
  if (!Array.isArray(keys)) return [];
  const wanted = new Set(keys.filter((k): k is string => typeof k === "string"));
  return CATALOG_FAMILIES.filter((f) => f.slug !== "undefined" && wanted.has(f.slug))
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((f) => ({ key: f.slug as CatalogFamilySlug, label: f.label, emoji: f.emoji }));
}
