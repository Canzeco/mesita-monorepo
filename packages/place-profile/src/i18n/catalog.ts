// THE CATALOG (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). place-profile has no i18n
// library of its own (Rules §2: it stays a plain React package, so Next's
// web-consumer and web-business, the two hosts that import it, never gain a
// dependency they didn't ask for) — just this flat key/value map per locale,
// read by the hook in ./index.tsx. Add a key here, in every locale, when a
// screen needs one; nothing here switches the active locale by itself.

export type PlaceProfileLocale = "en" | "es-MX";

export type PlaceProfileCatalogKey = "prepay";

export const PLACE_PROFILE_CATALOGS: Readonly<Record<PlaceProfileLocale, Readonly<Record<PlaceProfileCatalogKey, string>>>> = {
  en: {
    prepay: "Prepay",
  },
  "es-MX": {
    prepay: "Prepagar",
  },
};
