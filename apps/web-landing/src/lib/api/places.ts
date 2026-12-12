// Home's feed on the guest web (MESITA-6436), imported from the old guest
// web's src/lib/api/places.ts and cut to the two calls Home makes: rank
// (apiListAreaPool) and fill by id (apiFillAreaPool), both on
// consumer-catalog-list, which answers a caller with no account (OPEN in
// @mesita/place-profile/lib/anonymous-gate). Every read goes through
// invokeEF, never the database.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";
import { readRankAdIds, type RankMode } from "@/lib/catalog-modes";

/** Home's likes preview (MESITA-5226; named since MESITA-5687): the server's
 *  top three likers in its order, the stored total, and the first name of the
 *  first face. A face is the photo, else its initials. `sex` and `age` still
 *  ride the wire; the bar does not draw them. No id, no other name. */
export type PlaceLikeFace = {
  avatarUrl: string | null;
  sex: "female" | "male" | "other" | null;
  age: number | null;
  /** One or two capitals for a face with no photo. Absent on an older answer. */
  initials?: string | null;
};
export type PlaceLikes = {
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
  /** Mesita Premier (MESITA-2925, the paid tier since MESITA-2789):
   *  `places.boost_tier`, 0 none · 1 2X · 2 5X. Above 0 the name
   *  wears "Premier 2X" and the pin is red. Absent on an older payload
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
  /** The Enricher's long text (MESITA-6789). */
  description?: string | null;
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
  // The catalog cards used to show only what's strictly on the
  // places row (name, category, price_level, closes_at).
  // The "all info on the card too" checkpoint widens that to
  // mirror the place-detail overview grid. Every field below is
  // optional because the list-catalog / list-places EFs don't return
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
  /**
   * True while Enricher is still building the profile
   * (`places.content_state` = generating). Drives the
   * Enriching chip on swipe / catalog cards — same signal as place detail.
   */
  is_enriching?: boolean;
  /** A Google listing that is not a Mesita row yet (the bar's Google pick). */
  googleOnly?: boolean;
  /** The Area pipeline's breakdown for this place, computed by the server
   *  (MESITA-2379); only the one-pool Feed wire carries it. */
  area?: AreaDiagnostics;
  /** True when the place sits in an ad slot (the Inorganic lane,
   *  MESITA-4454): the only places that wear "Ad". A Premier place in an
   *  organic slot has no `ad`. list-places and a Catalog fill send it; Home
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
   *  list-catalog and list-places send it. */
  vouchers_up_to_pct?: number | null;
  /** The green Mesita Payments mark after the name (MESITA-3321): the place's
   *  account can charge, from the server; absent = no mark. list-catalog and
   *  list-places send it. */
  mesita_pay?: boolean;
  /** MESITA-5134: the server's one Prepay flag for this row (offers on,
   *  Stripe charging, not paused); false = no "Prepay N%". */
  vouchers_on_sale?: boolean;
  /** The offer button's slides (MESITA-3467): the vouchers the place sells
   *  now; absent = no button. list-catalog and list-places send it. */
  offers?: {
    sell: string[];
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
  /** Consumer Requests count. Requested is count > 0 and not enriched. */
  request_count?: number | null;
  google_place_id?: string | null;
};

/** Why a card is on Home: the server's gates and signals, "n/a" as null,
 *  "n/a", never 0; the client never recomputes any of it. */
export type AreaDiagnostics = {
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
    // `popularity` (the Area floor gate) retired in MESITA-3086.
  };
  signals: { proximity: number | null; popularity: number | null };
  /** Where the card came from; diagnostics and events only. `selected`
   *  died with the operator's mark (MESITA-2925). */
  source: "mesita" | "google";
  /** The factor `final` carries: Premier's tier number (2 · 5 · 10) for an
   *  Premier place, else 1 (MESITA-2925; the wire keeps the Selected-era
   *  name). Absent from an older EF. */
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

/** Where Places ranks from: always a point (MESITA-2501) — the device, a
 *  confirmed saved pin, or the city's centre. No radius (MESITA-2914). */
export type AreaOrigin = { lat: number; lng: number };

/** Home's ranked Catalog (MESITA-2379, the Catalog pipeline since
 *  MESITA-2909): every Mesita place, best first. */
export type AreaPool = {
  kind: "point" | "none";
  places: Place[];
  /** The first batch round's length (`weaves[0]`). */
  pageSize?: number;
  /** Each batch round's length, in `order` (MESITA-5429): a round is every
   *  lane's Batch size woven, and each later page is the next round. Absent
   *  from an older EF: pages of `pageSize`. */
  weaves?: number[];
  /** Every ranked id, best first (MESITA-3057): the server ranks once and
   *  Home fills cards by id from here. An older EF sends none, and the pool
   *  is then its own order: complete as returned. */
  order: string[];
  /** How far into `order` cards have landed (or been dropped as gone). */
  asked: number;
  /** The point `order` was ranked from: every fill scores from it, never
   *  from a newer fix. With a seed point (MESITA-4454, M-a) it is that. */
  rankedFrom: AreaOrigin | null;
  /** The question asked (MESITA-4454); every fill sends the same. */
  rankMode?: RankMode;
  /** The ids sitting in ad slots across the whole `order` (M-6), sent once
   *  with it; a fill never adds or removes one. Empty from an older EF, or
   *  refused from a two-lane answer that lacks it (M-d). */
  adIds: string[];
  /** id → its 1-based merged rank before the shuffle, for page 1 (M-c; it
   *  can exceed the page size, MESITA-5170);
   *  the temporary score label reads "#3 → 1st" from it (H1). */
  preShuffle: Record<string, number>;
  /** id → the lane the rank wove it from (MESITA-4517); each fill sends
   *  its ids' entries back so cards score by their lane. */
  laneOf?: Record<string, string>;
  /** The config row's `updatedAt` the rank read (DX-b); absent from an
   *  older EF. */
  updatedAt?: string | null;
  /** Discovery's `general.showScores` (MESITA-4757): false hides the
   *  temporary score overlay on the photos. Absent (an older EF) = shown. */
  showScores?: boolean;
};

function cleanPlace(place: Place): Place {
  return stripInsecurePhotos({
    ...place,
    photos: Array.isArray(place.photos) ? place.photos : [],
  });
}

/**
 * Places' Catalog (MESITA-2384, MESITA-2909): every Mesita place the server
 * scored and ranked, with no radius. The server ranks the whole catalog ONCE
 * and answers `order`, every ranked id, with the first page's cards
 * (MESITA-3057); `apiFillAreaPool` reads the rest by id as the guest scrolls.
 * `familyKeys` is a family row's question (MESITA-2438). None = every
 * family.
 *
 * DISCOVERY RANKING v2 (MESITA-4454): `rankMode` names the question
 * (nearby · popular · family), `shuffleSeed` this page load's seed for it
 * and `seedPoint` the point that seed was made at, which ranks while the
 * guest stays within 300 m of it. `origin` null sends no point: Proximity
 * abstains (never for nearby, which the caller does not ask without one).
 */
export async function apiListAreaPool(
  client: SupabaseClient,
  origin: AreaOrigin | null,
  familyKeys: readonly string[] = [],
  opts: {
    rankMode?: RankMode;
    shuffleSeed?: number;
    seedPoint?: AreaOrigin | null;
    /** Places Home has already shown (MESITA-4459; at least once with
     *  `seenV: 2`, MESITA-5170). */
    seen?: readonly string[];
    /** 2 = `seen` means "shown at least once" (MESITA-5170). */
    seenV?: 2;
  } = {},
): Promise<AreaPool> {
  const seedPoint = opts.seedPoint ?? null;
  const data = await invokeEF<{
    places?: Place[];
    location?: { kind?: "point" | "none" };
    pageSize?: number;
    weaves?: unknown;
    order?: unknown;
    lanes?: unknown;
    adIds?: unknown;
    preShuffle?: unknown;
    laneOf?: unknown;
    updatedAt?: unknown;
    rankMode?: unknown;
    showScores?: unknown;
  }>(client, "consumer-catalog-list", {
    unified: true,
    ids: true,
    ...(opts.rankMode ? { rankMode: opts.rankMode } : {}),
    ...(typeof opts.shuffleSeed === "number" ? { shuffleSeed: opts.shuffleSeed } : {}),
    ...(opts.seen && opts.seen.length > 0 ? { seen: [...opts.seen] } : {}),
    ...(opts.seenV === 2 ? { seenV: 2 } : {}),
    ...(seedPoint ? { seedLat: seedPoint.lat, seedLng: seedPoint.lng } : {}),
    ...(familyKeys.length > 0 ? { familyKeys: [...familyKeys] } : {}),
    // The point only scores: the Catalog has no radius (MESITA-2909).
    ...(origin ? { lat: origin.lat, lng: origin.lng, google: true } : {}),
  });
  const size = data.pageSize;
  const ads = readRankAdIds(data);
  if (ads.refused) {
    // A two-lane answer without its ad list (M-d): no row wears "Ad".
    console.error("[catalog] lanes without adIds: ads refused");
  }
  const adSet = new Set(ads.adIds);
  // Only the rank's list marks an ad: a card's own `ad` is kept only when
  // its id is in it.
  const places = (data.places ?? []).map((p) => {
    const c = cleanPlace(p);
    if (c.ad !== true || adSet.has(c.id)) return c;
    const { ad: _drop, ...rest } = c;
    void _drop;
    return rest as Place;
  });
  const pageSize = typeof size === "number" && Number.isFinite(size) && size > 0 ? size : null;
  const order = Array.isArray(data.order) && data.order.every((id) => typeof id === "string")
    ? (data.order as string[])
    : null;
  const rankedFrom = seedPoint ?? origin;
  return {
    kind: data.location?.kind ?? (rankedFrom ? "point" : "none"),
    places,
    ...(pageSize !== null ? { pageSize } : {}),
    ...(order ? readWeaves(data.weaves) : {}),
    // No `order` (an older EF): the answer is the whole list.
    order: order ?? places.map((p) => p.id),
    // The first page covers `order[0, pageSize)`: an id pass 2 did not
    // return there is never asked again.
    asked: order ? Math.min(pageSize ?? places.length, order.length) : places.length,
    rankedFrom: rankedFrom ? { lat: rankedFrom.lat, lng: rankedFrom.lng } : null,
    ...(opts.rankMode ? { rankMode: opts.rankMode } : {}),
    adIds: ads.adIds,
    preShuffle: readPreShuffle(data.preShuffle),
    laneOf: readLaneOf(data.laneOf),
    ...(typeof data.updatedAt === "string" || data.updatedAt === null
      ? { updatedAt: data.updatedAt }
      : {}),
    ...(typeof data.showScores === "boolean" ? { showScores: data.showScores } : {}),
  };
}

/** `weaves` as positive integer lengths; anything else = none. */
function readWeaves(raw: unknown): { weaves?: number[] } {
  if (!Array.isArray(raw) || raw.length === 0) return {};
  return raw.every((n) => typeof n === "number" && Number.isInteger(n) && n > 0) ? { weaves: raw as number[] } : {};
}

/** Where the page that starts at `asked` ends (MESITA-5429): the end of the
 *  batch round `asked` falls in, so every page is one round, each lane's
 *  Batch size; past the rounds, or with none, `asked + fallback`. */
export function pageEnd(asked: number, weaves: readonly number[] | undefined, fallback: number): number {
  let end = 0;
  for (const w of weaves ?? []) {
    end += w;
    if (end > asked) return end;
  }
  return asked + Math.max(1, fallback);
}

/** The batch round of `order` position `at` (0-based), or null with no rounds. */
export function roundAt(at: number, weaves: readonly number[] | undefined): number | null {
  if (!weaves || weaves.length === 0 || at < 0) return null;
  let end = 0;
  for (let i = 0; i < weaves.length; i++) {
    end += weaves[i];
    if (at < end) return i;
  }
  return weaves.length;
}

/** `laneOf` as id → lane key; anything else is dropped. */
function readLaneOf(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, k] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === "string") out[id] = k;
  }
  return out;
}

/** `preShuffle` as id → positive integer rank; anything else is dropped. */
function readPreShuffle(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof n === "number" && Number.isInteger(n) && n > 0) out[id] = n;
  }
  return out;
}

/**
 * The cards for ids from a pool's `order` (MESITA-3057), scored from the
 * point that order was ranked at, with the same `rankMode` (MESITA-4454).
 * `adIds` are the rank's ad-slot ids among `ids` (M-c): the server scores
 * them with the mode's Inorganic row. Ids the server no longer shows (gone,
 * gated) are simply absent; the rest come back in the asked order.
 */
export async function apiFillAreaPool(
  client: SupabaseClient,
  rankedFrom: AreaOrigin | null,
  familyKeys: readonly string[],
  ids: readonly string[],
  opts: { rankMode?: RankMode; adIds?: readonly string[]; laneOf?: Readonly<Record<string, string>> } = {},
): Promise<Place[]> {
  const laneOf = Object.fromEntries(
    ids.flatMap((id) => (opts.laneOf?.[id] ? [[id, opts.laneOf[id]] as const] : [])),
  );
  const data = await invokeEF<{ places?: Place[] }>(client, "consumer-catalog-list", {
    unified: true,
    fill: [...ids],
    ...(opts.rankMode ? { rankMode: opts.rankMode } : {}),
    ...(opts.adIds && opts.adIds.length > 0 ? { adIds: [...opts.adIds] } : {}),
    ...(Object.keys(laneOf).length > 0 ? { laneOf } : {}),
    ...(familyKeys.length > 0 ? { familyKeys: [...familyKeys] } : {}),
    ...(rankedFrom ? { lat: rankedFrom.lat, lng: rankedFrom.lng } : {}),
  });
  return (data.places ?? []).map(cleanPlace);
}

/** A pool with a fill's cards appended in `order`'s order, each place once,
 *  and `asked` moved past the slice the fill covered. */
export function mergeFilledPlaces(pool: AreaPool, filled: readonly Place[], askedTo: number): AreaPool {
  const seen = new Set(pool.places.map((p) => p.id));
  return {
    ...pool,
    places: [...pool.places, ...filled.filter((p) => !seen.has(p.id))],
    asked: Math.min(askedTo, pool.order.length),
  };
}

// Legacy rows may carry http:// photos. Next.js Image rejects them and
// would crash the whole page; filter to https before render. A Google
// photoUri (https://lh3.googleusercontent.com/…) passes.
export function stripInsecurePhotos<T extends { photos?: string[] | null }>(
  v: T,
): Omit<T, "photos"> & { photos: string[] } {
  const photos = Array.isArray(v.photos) ? v.photos : [];
  return { ...v, photos: photos.filter((p) => p.startsWith("https://")) };
}
