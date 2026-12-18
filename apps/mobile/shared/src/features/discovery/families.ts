import { FAMILY_PICTURES } from "@/components/family-pictures";

// The chips, in the web's order. The keys are the backend's and are never
// renamed; the pictures are Fluent Emoji Flat. Nearby and Popular stay
// Search's chips; Home asks them from its top bar (Pato, MESITA-5176).

export const CHIPS = [
  { key: "near", label: "Nearby", picture: FAMILY_PICTURES.near },
  { key: "all", label: "Popular", picture: FAMILY_PICTURES.all },
  { key: "restaurants", label: "Restaurants", picture: FAMILY_PICTURES.restaurants },
  { key: "coffee", label: "Coffee", picture: FAMILY_PICTURES.coffee },
  { key: "drinks", label: "Bar", picture: FAMILY_PICTURES.drinks },
  { key: "breakfast", label: "Breakfast", picture: FAMILY_PICTURES.breakfast },
  { key: "brunch", label: "Brunch", picture: FAMILY_PICTURES.brunch },
  { key: "dinner", label: "Dinner", picture: FAMILY_PICTURES.dinner },
  { key: "quick_bite", label: "Quick", picture: FAMILY_PICTURES.quick_bite },
  { key: "tacos", label: "Tacos", picture: FAMILY_PICTURES.tacos },
  { key: "seafood", label: "Seafood", picture: FAMILY_PICTURES.seafood },
  { key: "asian", label: "Asian", picture: FAMILY_PICTURES.asian },
  { key: "european", label: "European", picture: FAMILY_PICTURES.european },
  { key: "fancy", label: "Fancy", picture: FAMILY_PICTURES.fancy },
  { key: "steak", label: "Steak", picture: FAMILY_PICTURES.steak },
  { key: "japanese", label: "Japanese", picture: FAMILY_PICTURES.japanese },
  { key: "american", label: "American", picture: FAMILY_PICTURES.american },
  { key: "healthy", label: "Healthy", picture: FAMILY_PICTURES.healthy },
  { key: "italian", label: "Italian", picture: FAMILY_PICTURES.italian },
  { key: "sushi", label: "Sushi", picture: FAMILY_PICTURES.sushi },
  { key: "pizza", label: "Pizza", picture: FAMILY_PICTURES.pizza },
  { key: "burgers", label: "Burgers", picture: FAMILY_PICTURES.burgers },
  { key: "arabic", label: "Arabic", picture: FAMILY_PICTURES.arabic },
  { key: "sweet", label: "Dessert", picture: FAMILY_PICTURES.sweet },
  { key: "night_out", label: "Club", picture: FAMILY_PICTURES.night_out },
  { key: "fun", label: "Fun", picture: FAMILY_PICTURES.fun },
  { key: "casino", label: "Casino", picture: FAMILY_PICTURES.casino },
] as const;

export type ChipKey = (typeof CHIPS)[number]["key"];
export type Chip = {
  key: ChipKey;
  label: string;
  picture: number;
};

const SPECIAL: readonly ChipKey[] = ["near", "all"];
export const isSpecial = (key: ChipKey) => SPECIAL.includes(key);

/** Search's chips: All, then every family, as Home's row. No Nearby or
 *  Popular on the map (Pato, 2026-11-29, MESITA-5199: "its just all and
 *  then the places"). */
export function chipsFor(): readonly Chip[] {
  return homeChips();
}

/** Home's top bar, three equal segments (Pato, MESITA-5176): the lens the
 *  family row is read through, or the Social feed. */
export const LENSES = [
  // AN ICON BEFORE EACH WORD (Pato, 2026-11-29, MESITA-5177): the pin, the
  // star and the face the chips wore.
  { key: "nearby", label: "Nearby", picture: FAMILY_PICTURES.near },
  { key: "popular", label: "Popular", picture: FAMILY_PICTURES.all },
  { key: "social", label: "Social", picture: FAMILY_PICTURES.social },
] as const;
export type Lens = (typeof LENSES)[number]["key"];

/** A segment of Home's bar: a lens, or Places, a picked city's list. */
export type BarKey = Lens | "places";
export type Segment = { key: BarKey; label: string; picture: number };

/** PLACES OR NEARBY AND POPULAR, NEVER BOTH (Pato, 2026-12-14, MESITA-6945:
 *  "imagine Places Nearby Popular Social are four sections but always either
 *  (places) or (nearby and popular) are hidden"). A city reads Places ·
 *  Social; a point Nearby · Popular · Social only while `SPLIT_POINT_BAR`
 *  (below) is true. */
const PLACES: Segment = { key: "places", label: "Places", picture: FAMILY_PICTURES.every };
export const CITY_BAR: readonly Segment[] = [PLACES, LENSES[2]];
/** ONE LIST WHILE THE CATALOG IS THIN (Pato, 2026-12-14, MESITA-6958:
 *  "since i don't yet have enough places, instead of having nearby and
 *  popular and social i should only have Places and Social"). False: a point
 *  reads Places · Social too, and the server ranks every Home list with the
 *  Proximity row (MESITA-7432). True brings Nearby · Popular · Social back for
 *  a point; the server then needs a row for each (discovery-feeds.ts). */
export const SPLIT_POINT_BAR: boolean = false;
export const POINT_BAR: readonly Segment[] = SPLIT_POINT_BAR ? LENSES : CITY_BAR;
/** The lens a point's list asks: the chosen one when the bar is split, else
 *  always the same one, so a remembered or linked Popular opens Places. */
export const pointLens = (lens: RankLens): RankLens => (SPLIT_POINT_BAR ? lens : "nearby");
export type RankLens = Exclude<Lens, "social">;

/** Home's family row and Menu: All (every family, in the star Popular
 *  wore), then the families. Nearby and Popular left for the top bar
 *  (MESITA-5176); Saved is Me › Saved (MESITA-5161, MESITA-5463). */
export function homeChips(): readonly Chip[] {
  return CHIPS.flatMap((c): Chip[] => {
    if (c.key === "near") return [];
    // All wears its own flat storefront (MESITA-5184; a line store under
    // MESITA-5183): the ⭐ is Popular's, on the top bar (MESITA-5177).
    return [c.key === "all" ? { ...c, label: "All", picture: FAMILY_PICTURES.every } : c];
  });
}

/** What Home asks: a lens, or a picked city (MESITA-6912), which ranks with
 *  the Map and City lanes over its circle of `radiusKm`. */
export type Question =
  | { rankMode: RankLens; familyKeys: string[] }
  | { rankMode: "city"; familyKeys: string[]; radiusKm: number };

/** A chip's families: none for a special (every family), else its own. */
export function familiesOf(key: ChipKey): string[] {
  return isSpecial(key) ? [] : [key];
}

/** What Home asks the catalog: the lens times the family. Never rankMode
 *  "family" since MESITA-5176. */
export function questionOf(lens: RankLens, key: ChipKey): Question {
  return { rankMode: lens, familyKeys: familiesOf(key) };
}

/** A picked city's question (MESITA-6912): no lens, the city's circle. */
export function cityQuestionOf(radiusKm: number, key: ChipKey): Question {
  return { rankMode: "city", familyKeys: familiesOf(key), radiusKm };
}

/** One list per question, the deleted web guest app's modeKey: the family is in it for both
 *  lenses, so Nearby·Tacos and Popular·Tacos never share a seed (MESITA-5176). */
export function questionKey(q: Question): string {
  return `${q.rankMode}:${q.familyKeys.join(",")}`;
}
