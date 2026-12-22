// The place card's shape on the guest web (MESITA-6436), imported from the
// old guest web's src/lib/api/places.ts: `Place`, what consumer-catalog-list
// and consumer-places-list answer, and `stripInsecurePhotos`. Home's rank
// and fill calls are gone (MESITA-6995); Search reads through
// components/guest/search/catalog-api.ts, which goes through invokeEF,
// never the database.

/** Home's likes preview (MESITA-5226, MESITA-5687): the server's
 *  three newest likers in its order, the stored total, and the first name of the
 *  first face. A face is the photo, else its initials. `sex` and `age` still
 *  ride the wire; the bar does not draw them. No id, no other name. */
type PlaceLikeFace = {
  avatarUrl: string | null;
  sex: "female" | "male" | "other" | null;
  age: number | null;
  /** One or two capitals for a face with no photo. Absent on an older answer. */
  initials?: string | null;
};
type PlaceLikes = {
  total: number;
  faces: PlaceLikeFace[];
  /** Null when the lead gave no first name; absent on an older answer. */
  lead?: { name: string } | null;
};

export type Place = {
  /** Home's like bar (MESITA-5226); null or absent = no likes to show. */
  likes?: PlaceLikes | null;
  /** Server's answer: did an Enrich run complete (`enriched_at` set,
   *  MESITA-2154)? Absent on an older payload, where `enriched_at` alone
   *  answers, never `content_state`. */
  enriched?: boolean | null;
  /** Mesita Premier, the paid tier: `places.boost_tier`, 0 none ·
   *  1 Premier · 2 Max (old Max days only). Above 0 the card wears the
   *  Premier pill (PremierPill) and the pin is amber. Absent on an older payload
   *  reads as not Premier. */
  boost_tier?: number | null;
  id: string;
  slug: string;
  name: string;
  category: string | null;
  /** Family from the EF. Exactly one when classified. */
  family_keys?: string[];
  category_label?: string | null;
  price_level: number | null;
  // ISO 4217 code from public.places.currency (default "MXN"). Every
  // monetary amount on this place — price ranges, future cover charges —
  // is denominated in this currency so the UI can render the right prefix
  // ("MX$", "$", "€") without hard-coding it.
  currency: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  closes_at: string | null;
  phone: string | null;
  pitch: string | null;
  story: string | null;
  photos: string[];
  /** The round profile picture (MESITA-3528): the owner's pick, else the cover. */
  profile_photo?: string | null;
  website_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  whatsapp_url: string | null;
  opentable_url: string | null;
  uber_eats_url: string | null;
  google_maps_url: string | null;
  created_at: string;

  // ── Overview parity (optional) ────────────────────────────────────
  //
  // Beyond the places row (name, category, price_level, closes_at),
  // the catalog cards mirror the place-detail overview grid. Every field below is
  // optional because consumer-catalog-list / consumer-places-list don't return
  // them yet — the card hides cells when the field is null/undefined,
  // so the contract degrades cleanly until the EF starts populating
  // them (sourced from Google Places + cached on the row).
  google_rating?: number | null;
  google_count?: number | null;
  /** Place's Instagram follower count (read-only signal). */
  instagram_followers_count?: number | null;
  /** Place's Facebook follower count (MESITA-6789). */
  facebook_followers?: number | null;
  /** Pre-formatted with the currency, e.g. "MX$200–300". */
  price_range?: string | null;
  /** Short relative timestamp like "2 days ago" (server-formatted). */
  last_updated_label?: string | null;
  open_now?: boolean | null;
  opens_at?: string | null;
  distance_km?: number | null;
  zone?: string | null;
  /** A Google listing that is not a Mesita row yet (the bar's Google pick). */
  googleOnly?: boolean;
  /** The Area pipeline's breakdown for this place, computed by the server
   *  (MESITA-2379); only the one-pool Feed wire carries it. */
  area?: AreaDiagnostics;
  /** True when the place sits in an ad slot (a Premier slot,
   *  MESITA-7432): the only places that wear "Ad". A Premier place in a
   *  regular spot has no `ad`. consumer-places-list and a Catalog fill send it; Home
   *  reads the rank's `adIds` instead (`isAdPlace`). */
  ad?: true;
  /** The Catalog lane that scored this card (MESITA-4517), a recipe row
   *  key: `nearby`, `popular` or `premier` (MESITA-5162); absent from an older EF. */
  lane?: string;
  /** Alias shipped on Google-only stubs (`from_google`). */
  from_google?: boolean;
  // Generic product payload. Menus are carried in products.menu.
  products?: Record<string, unknown> | null;
  /** Guest Reserve CTA. Absent or true offers Reserve; false = Not / walk-in. */
  reservations_enabled?: boolean | null;
  /** The Home tile's voucher line (MESITA-3312) and the Search card's promo
   *  strip (MESITA-3327): the best bonus among the vouchers the place sells
   *  now, a whole percent from the server; null or absent = no line.
   *  consumer-catalog-list and consumer-places-list send it. */
  vouchers_up_to_pct?: number | null;
  /** The green Mesita Payments mark after the name (MESITA-3321): the place's
   *  account can charge, from the server; absent = no mark.
   *  consumer-catalog-list and consumer-places-list send it. */
  mesita_pay?: boolean;
  /** MESITA-5134: the server's one Prepay flag for this row (offers on,
   *  Stripe charging, not paused); false = no "Prepay N%". */
  vouchers_on_sale?: boolean;
  /** The offer button's slides (MESITA-3467): the vouchers the place sells
   *  now; absent = no button. consumer-catalog-list and consumer-places-list
   *  send it. */
  offers?: {
    sell: string[];
    /** Each voucher's bonus here, in whole percent (MESITA-4764). */
    voucher_pct?: Partial<Record<string, number>> | null;
    /** The bonus a bid starts at, where the place takes bids (MESITA-7659). */
    bid_pct?: number | null;
  } | null;

  // ── Raw EF columns (optional) ─────────────────────────────────────
  //
  // Discover EFs return the full public places projection; these ride on
  // every Place at runtime and feed enrichPlaceOverview / discovery
  // filters. Declared here so call sites don't cast through Record.
  /** Google Places overall stars (source for `google_rating`). */
  google_stars_overall?: number | null;
  /** Google review count (source for `google_count`). */
  google_review_count?: number | null;
  /** Weekly hours jsonb — same shape `computeOpenState` reads. */
  hours?: unknown;
  timezone?: string | null;
  city?: string | null;
  enriched_at?: string | null;
  /** Enricher pipeline state (`generating` / `ready` / `failed`). */
  content_state?: string | null;
  /** Consumer Requests count. */
  request_count?: number | null;
  google_place_id?: string | null;
};

/** Why a card is on Home: the server's gates and signals, "n/a" as null,
 *  "n/a", never 0; the client never recomputes any of it. */
type AreaDiagnostics = {
  /** The families the Family gate read: a list, none primary (MESITA-2808). */
  familyKeys: string[];
  gates: {
    family: 0 | 1;
    /** Territory is gone (MESITA-2500, MESITA-2603): Radius is the only
     *  location gate. */
    radius: 0 | 1 | null;
    active: 1;
    ready: 1 | null;
    reviews: 1 | null;
  };
  signals: { proximity: number | null; popularity: number | null };
  /** Where the card came from; diagnostics and events only. `selected`
   *  died with the operator's mark (MESITA-2925). */
  source: "mesita" | "google";
  /** The factor `final` carries: Premier's multiplier (premierFactorOf, the
   *  operator's, default 2) for a Premier place, else 1 (MESITA-2925; the
   *  wire keeps the Selected-era name). Absent from an older EF. */
  selectedFactor?: number;
  /** The sources that found the place (MESITA-2703); diagnostics only,
   *  no card draws it. */
  foundBy?: string[];
  /** Km from the anchor and the Distance penalty k (MESITA-2830); absent
   *  from an older EF. */
  distanceKm?: number | null;
  distancePenalty?: number;
  /** premierFactor ^ PremierExp, the scored Premier value (MESITA-4454,
   *  DX-e): 1 on every Organic row. Absent from an older EF. */
  premierBoost?: number;
  /** The Timing multiplier, (0.5 + 0.5·x)^exp, and its x (availability
   *  now, five periods from this hour with an average hour = 1, MESITA-5421; null = no hours). MESITA-5253; absent from an
   *  older EF. */
  timing?: number;
  timingX?: number | null;
  /** The half distance Proximity read (km); absent from an older EF. */
  halfKm?: number | null;
  /** Popularity's halves (MESITA-4517, the dev score tag): Google before
   *  the boost, and Foursquare's raw 0–1 score with its multiplier.
   *  Absent from an older EF. */
  google?: number | null;
  foursquare?: { raw: number | null; boost: number };
  final: number;
  formula: "point" | "none";
};

// Legacy rows may carry http:// photos. Next.js Image rejects them and
// would crash the whole page; filter to https before render. A Google
// photoUri (https://lh3.googleusercontent.com/…) passes.
export function stripInsecurePhotos<T extends { photos?: string[] | null }>(
  v: T,
): Omit<T, "photos"> & { photos: string[] } {
  const photos = Array.isArray(v.photos) ? v.photos : [];
  return { ...v, photos: photos.filter((p) => p.startsWith("https://")) };
}
