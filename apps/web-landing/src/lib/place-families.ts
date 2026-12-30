// Twenty-five guest families (MESITA-4820), plus Undefined last. Undefined is not a filter.
// Each guest family has one emoji. That mark is the rail title and the
// same mark in the admin console. A place may wear more than one (MESITA-2749);
// its families are a dictionary of its Google categories, never a model's
// pick and never edited by hand (MESITA-2834). Two rails sit past the table
// (MESITA-4588): Fun and Casino.
// One word each (MESITA-2760). The words are `guest.search.families.<key>` in
// the catalogs; the keys stay as stored.

export type FamilyKey =
  | "restaurants"
  | "coffee"
  | "drinks"
  | "breakfast"
  | "brunch"
  | "dinner"
  | "quick_bite"
  | "tacos"
  | "seafood"
  | "asian"
  | "european"
  | "fancy"
  | "steak"
  | "japanese"
  | "american"
  | "healthy"
  | "italian"
  | "sushi"
  | "pizza"
  | "burgers"
  | "arabic"
  | "sweet"
  | "night_out"
  | "fun"
  | "casino"
  | "undefined";

type PlaceFamily = {
  key: FamilyKey;
  emoji: string;
};

const PLACE_FAMILIES: PlaceFamily[] = [
  { key: "restaurants", emoji: "🍽️" },
  { key: "coffee", emoji: "☕" },
  { key: "drinks", emoji: "🍻" },
  { key: "breakfast", emoji: "🍳" },
  { key: "brunch", emoji: "🥞" },
  { key: "dinner", emoji: "🌙" },
  { key: "quick_bite", emoji: "⚡" },
  { key: "tacos", emoji: "🌮" },
  { key: "seafood", emoji: "🦐" },
  { key: "asian", emoji: "🍥" },
  { key: "european", emoji: "🥨" },
  { key: "fancy", emoji: "🥂" },
  { key: "steak", emoji: "🥩" },
  { key: "japanese", emoji: "🍱" },
  { key: "american", emoji: "🍟" },
  { key: "healthy", emoji: "🥗" },
  { key: "italian", emoji: "🍝" },
  { key: "sushi", emoji: "🍣" },
  { key: "pizza", emoji: "🍕" },
  { key: "burgers", emoji: "🍔" },
  { key: "arabic", emoji: "🧆" },
  { key: "sweet", emoji: "🍰" },
  { key: "night_out", emoji: "🪩" },
  { key: "fun", emoji: "🎯" },
  { key: "casino", emoji: "🎰" },
  { key: "undefined", emoji: "·" },
];

export const FILTERABLE_PLACE_FAMILIES: PlaceFamily[] = PLACE_FAMILIES.filter(
  (family) => family.key !== "undefined",
);
