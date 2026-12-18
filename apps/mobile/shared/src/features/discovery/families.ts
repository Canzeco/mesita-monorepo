import { FAMILY_PICTURES } from "@/components/family-pictures";
import i18n from "@/lib/i18n/config";

// The chips, in the web's order. The keys are the backend's and are never
// renamed; the pictures are Fluent Emoji Flat. Nearby and Popular stay
// Search's chips; Home asks them from its top bar (Pato, MESITA-5176).

export const CHIPS = [
  { key: "near", get label() { return i18n.t("home.label.nearby"); }, picture: FAMILY_PICTURES.near },
  { key: "all", get label() { return i18n.t("home.label.popular"); }, picture: FAMILY_PICTURES.all },
  { key: "restaurants", get label() { return i18n.t("home.label.restaurants"); }, picture: FAMILY_PICTURES.restaurants },
  { key: "coffee", get label() { return i18n.t("home.label.coffee"); }, picture: FAMILY_PICTURES.coffee },
  { key: "drinks", get label() { return i18n.t("home.label.bar"); }, picture: FAMILY_PICTURES.drinks },
  { key: "breakfast", get label() { return i18n.t("home.label.breakfast"); }, picture: FAMILY_PICTURES.breakfast },
  { key: "brunch", get label() { return i18n.t("home.label.brunch"); }, picture: FAMILY_PICTURES.brunch },
  { key: "dinner", get label() { return i18n.t("home.label.dinner"); }, picture: FAMILY_PICTURES.dinner },
  { key: "quick_bite", get label() { return i18n.t("home.label.quick"); }, picture: FAMILY_PICTURES.quick_bite },
  { key: "tacos", get label() { return i18n.t("home.label.tacos"); }, picture: FAMILY_PICTURES.tacos },
  { key: "seafood", get label() { return i18n.t("home.label.seafood"); }, picture: FAMILY_PICTURES.seafood },
  { key: "asian", get label() { return i18n.t("home.label.asian"); }, picture: FAMILY_PICTURES.asian },
  { key: "european", get label() { return i18n.t("home.label.european"); }, picture: FAMILY_PICTURES.european },
  { key: "fancy", get label() { return i18n.t("home.label.fancy"); }, picture: FAMILY_PICTURES.fancy },
  { key: "steak", get label() { return i18n.t("home.label.steak"); }, picture: FAMILY_PICTURES.steak },
  { key: "japanese", get label() { return i18n.t("home.label.japanese"); }, picture: FAMILY_PICTURES.japanese },
  { key: "american", get label() { return i18n.t("home.label.american"); }, picture: FAMILY_PICTURES.american },
  { key: "healthy", get label() { return i18n.t("home.label.healthy"); }, picture: FAMILY_PICTURES.healthy },
  { key: "italian", get label() { return i18n.t("home.label.italian"); }, picture: FAMILY_PICTURES.italian },
  { key: "sushi", get label() { return i18n.t("home.label.sushi"); }, picture: FAMILY_PICTURES.sushi },
  { key: "pizza", get label() { return i18n.t("home.label.pizza"); }, picture: FAMILY_PICTURES.pizza },
  { key: "burgers", get label() { return i18n.t("home.label.burgers"); }, picture: FAMILY_PICTURES.burgers },
  { key: "arabic", get label() { return i18n.t("home.label.arabic"); }, picture: FAMILY_PICTURES.arabic },
  { key: "sweet", get label() { return i18n.t("home.label.dessert"); }, picture: FAMILY_PICTURES.sweet },
  { key: "night_out", get label() { return i18n.t("home.label.club"); }, picture: FAMILY_PICTURES.night_out },
  { key: "fun", get label() { return i18n.t("home.label.fun"); }, picture: FAMILY_PICTURES.fun },
  { key: "casino", get label() { return i18n.t("home.label.casino"); }, picture: FAMILY_PICTURES.casino },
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
  { key: "nearby", get label() { return i18n.t("home.label.nearby"); }, picture: FAMILY_PICTURES.near },
  { key: "popular", get label() { return i18n.t("home.label.popular"); }, picture: FAMILY_PICTURES.all },
  { key: "social", get label() { return i18n.t("home.label.social"); }, picture: FAMILY_PICTURES.social },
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
const PLACES: Segment = { key: "places", get label() { return i18n.t("app.label.places"); }, picture: FAMILY_PICTURES.every };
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
    return [c.key === "all" ? { ...c, label: i18n.t("home.label.all"), picture: FAMILY_PICTURES.every } : c];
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
