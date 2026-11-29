// The chips, in the web's order. The keys are the backend's and are never
// renamed; the pictures are Fluent Emoji Flat. Nearby and Popular stay
// Search's chips; Home asks them from its top bar (Pato, MESITA-5176).

export const CHIPS = [
  { key: "saved", label: "Saved", picture: require("../../../assets/families/saved.svg") },
  { key: "near", label: "Nearby", picture: require("../../../assets/families/near.svg") },
  { key: "all", label: "Popular", picture: require("../../../assets/families/all.svg") },
  { key: "restaurants", label: "Restaurants", picture: require("../../../assets/families/restaurants.svg") },
  { key: "coffee", label: "Coffee", picture: require("../../../assets/families/coffee.svg") },
  { key: "drinks", label: "Bar", picture: require("../../../assets/families/drinks.svg") },
  { key: "breakfast", label: "Breakfast", picture: require("../../../assets/families/breakfast.svg") },
  { key: "brunch", label: "Brunch", picture: require("../../../assets/families/brunch.svg") },
  { key: "dinner", label: "Dinner", picture: require("../../../assets/families/dinner.svg") },
  { key: "quick_bite", label: "Quick", picture: require("../../../assets/families/quick_bite.svg") },
  { key: "tacos", label: "Tacos", picture: require("../../../assets/families/tacos.svg") },
  { key: "seafood", label: "Seafood", picture: require("../../../assets/families/seafood.svg") },
  { key: "asian", label: "Asian", picture: require("../../../assets/families/asian.svg") },
  { key: "european", label: "European", picture: require("../../../assets/families/european.svg") },
  { key: "fancy", label: "Fancy", picture: require("../../../assets/families/fancy.svg") },
  { key: "steak", label: "Steak", picture: require("../../../assets/families/steak.svg") },
  { key: "japanese", label: "Japanese", picture: require("../../../assets/families/japanese.svg") },
  { key: "american", label: "American", picture: require("../../../assets/families/american.svg") },
  { key: "healthy", label: "Healthy", picture: require("../../../assets/families/healthy.svg") },
  { key: "italian", label: "Italian", picture: require("../../../assets/families/italian.svg") },
  { key: "sushi", label: "Sushi", picture: require("../../../assets/families/sushi.svg") },
  { key: "pizza", label: "Pizza", picture: require("../../../assets/families/pizza.svg") },
  { key: "burgers", label: "Burgers", picture: require("../../../assets/families/burgers.svg") },
  { key: "arabic", label: "Arabic", picture: require("../../../assets/families/arabic.svg") },
  { key: "sweet", label: "Dessert", picture: require("../../../assets/families/sweet.svg") },
  { key: "night_out", label: "Club", picture: require("../../../assets/families/night_out.svg") },
  { key: "fun", label: "Fun", picture: require("../../../assets/families/fun.svg") },
  { key: "casino", label: "Casino", picture: require("../../../assets/families/casino.svg") },
] as const;

export type ChipKey = (typeof CHIPS)[number]["key"];
export type Chip = {
  key: ChipKey;
  label: string;
  picture: number;
};

const SPECIAL: readonly ChipKey[] = ["saved", "near", "all"];
export const isSpecial = (key: ChipKey) => SPECIAL.includes(key);

/** Search's chips: All, then every family, Home's row without Saved. No
 *  Nearby or Popular on the map (Pato, 2026-11-29, MESITA-5199: "its just
 *  all and then the places"). */
export function chipsFor(): readonly Chip[] {
  return homeChips(false);
}

/** Home's top bar, three equal segments (Pato, MESITA-5176): the lens the
 *  family row is read through, or the Social feed. */
export const LENSES = [
  // AN ICON BEFORE EACH WORD (Pato, 2026-11-29, MESITA-5177): the pin, the
  // star and the face the chips wore.
  { key: "nearby", label: "Nearby", picture: require("../../../assets/families/near.svg") as number },
  { key: "popular", label: "Popular", picture: require("../../../assets/families/all.svg") as number },
  { key: "social", label: "Social", picture: require("../../../assets/families/social.svg") as number },
] as const;
export type Lens = (typeof LENSES)[number]["key"];
export type RankLens = Exclude<Lens, "social">;

/** Home's family row and Menu: Saved (a member's), All (every family, in the
 *  star Popular wore), then the families. Nearby and Popular left for the
 *  top bar (MESITA-5176). */
export function homeChips(member: boolean): readonly Chip[] {
  return CHIPS.flatMap((c): Chip[] => {
    if (c.key === "near" || (c.key === "saved" && !member)) return [];
    // All wears its own flat storefront (MESITA-5184; a line store under
    // MESITA-5183): the ⭐ is Popular's, on the top bar (MESITA-5177).
    return [c.key === "all" ? { ...c, label: "All", picture: require("../../../assets/families/every.svg") as number } : c];
  });
}

export type Question = { rankMode: RankLens; familyKeys: string[] };

/** A chip's families: none for a special (every family), else its own. */
export function familiesOf(key: ChipKey): string[] {
  return isSpecial(key) ? [] : [key];
}

/** What Home asks the catalog: the lens times the family. Never rankMode
 *  "family" since MESITA-5176. */
export function questionOf(lens: RankLens, key: ChipKey): Question {
  return { rankMode: lens, familyKeys: familiesOf(key) };
}

/** One list per question, the web's modeKey: the family is in it for both
 *  lenses, so Nearby·Tacos and Popular·Tacos never share a seed (MESITA-5176). */
export function questionKey(q: Question): string {
  return `${q.rankMode}:${q.familyKeys.join(",")}`;
}
