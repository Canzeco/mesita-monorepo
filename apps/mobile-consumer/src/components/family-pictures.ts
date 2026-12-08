// The families' pictures: Fluent Emoji Flat, bundled as SVG. One list for
// every screen that draws a family — Home's and Search's chips and the
// place's Tags box — so a family looks the same everywhere and never leans
// on the phone's emoji font (MESITA-6322: an emoji drawn as text showed as
// "?" in the Tags box). The keys are the backend's family slugs, plus the
// chips' own pictures (near, all, every, social, saved).

export const FAMILY_PICTURES = {
  near: require("../../assets/families/near.svg"),
  all: require("../../assets/families/all.svg"),
  every: require("../../assets/families/every.svg"),
  social: require("../../assets/families/social.svg"),
  saved: require("../../assets/families/saved.svg"),
  restaurants: require("../../assets/families/restaurants.svg"),
  coffee: require("../../assets/families/coffee.svg"),
  drinks: require("../../assets/families/drinks.svg"),
  breakfast: require("../../assets/families/breakfast.svg"),
  brunch: require("../../assets/families/brunch.svg"),
  dinner: require("../../assets/families/dinner.svg"),
  quick_bite: require("../../assets/families/quick_bite.svg"),
  tacos: require("../../assets/families/tacos.svg"),
  seafood: require("../../assets/families/seafood.svg"),
  asian: require("../../assets/families/asian.svg"),
  european: require("../../assets/families/european.svg"),
  fancy: require("../../assets/families/fancy.svg"),
  steak: require("../../assets/families/steak.svg"),
  japanese: require("../../assets/families/japanese.svg"),
  american: require("../../assets/families/american.svg"),
  healthy: require("../../assets/families/healthy.svg"),
  italian: require("../../assets/families/italian.svg"),
  sushi: require("../../assets/families/sushi.svg"),
  pizza: require("../../assets/families/pizza.svg"),
  burgers: require("../../assets/families/burgers.svg"),
  arabic: require("../../assets/families/arabic.svg"),
  sweet: require("../../assets/families/sweet.svg"),
  night_out: require("../../assets/families/night_out.svg"),
  fun: require("../../assets/families/fun.svg"),
  casino: require("../../assets/families/casino.svg"),
} as Record<string, number>;

/** A family's picture, or null for a slug with none. */
export function familyPicture(slug: string): number | null {
  return Object.prototype.hasOwnProperty.call(FAMILY_PICTURES, slug) ? FAMILY_PICTURES[slug] : null;
}
