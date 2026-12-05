// Frontend API surface for the consumer-facing place Edge Functions.
//
// Architectural constraints honoured:
// - Clients NEVER query the database directly. Every read or write goes
//   through an Edge Function via `supabase.functions.invoke`.
// - Each helper here calls exactly one Edge Function and never composes
//   multiple Edge Functions (composition belongs inside the function).

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";
import { placeRowToDetail } from "@/lib/adapters/place-to-detail";
import type { ResolvedTag } from "@/lib/adapters/place-to-detail";
import type { PlaceDetail } from "@/lib/place-detail";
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
  /** The Search map's score for this place (MESITA-2504 debug): the two
   *  signals, the sources that found it and the product. Only list-places
   *  sends it. */
  score?: MapScore;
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

// Discover surfaces (the Search map, Home's Feed) go through dedicated EFs.
// The helpers below are thin invokers; the selection logic lives in the EFs
// (the Area pipeline) so we can iterate on it without redeploying the web app.

/** One Search map place's score (MESITA-2504). `null` is "n/a", never 0. */
export type MapScore = {
  proximity: number | null;
  popularity: number | null;
  final: number;
  /** The factor `final` carries: Premier's tier number (2 · 5 · 10) for an
   *  Premier place, else 1 (MESITA-2925; the wire keeps the Selected-era
   *  name). Absent from an older EF. */
  selectedFactor?: number;
  /** The sources that found the place (MESITA-2703); diagnostics only. */
  foundBy?: string[];
  /** Km from the anchor and the Distance penalty k Proximity read
   *  (MESITA-2830); absent from an older EF. */
  distanceKm?: number | null;
  distancePenalty?: number;
  /** premierFactor ^ PremierExp, the scored Premier value (MESITA-4454,
   *  DX-e): 1 on every Organic row. Absent from an older EF. */
  premierBoost?: number;
  /** The Timing multiplier, (0.5 + 0.5·x)^exp, and its x (availability
   *  now, six periods from this hour with an average hour = 1, MESITA-5421; null = no hours). MESITA-5253; absent from an
   *  older EF. */
  timing?: number;
  timingX?: number | null;
};

/** A Map dot (MESITA-3980): a ranked place past the pins, where it is and
 *  nothing else — "zoom in here", never a card. */
export type MapDot = { id: string; lat: number; lng: number; premier: boolean };

type ViewportPlaces = {
  places: Place[];
  /** Places n+1…m of this view (MESITA-3980): small dots, no card. */
  dots: MapDot[];
  /** The circle the server gated on (km): the screen's, else the
   *  operator's (MESITA-2504). */
  radiusKm?: number;
  reloadMinKm?: number;
  reloadMinSec?: number;
  /** Seconds the map must be still before a guest move reloads it
   *  (MESITA-2440). The client defaults to 1.5 s until the EF sends it. */
  reloadIdleSec?: number;
  /** Min share of the last-reload screen a guest move must cover (MESITA-2732). */
  reloadMinViewportPct?: number;
};

/** The visible map, as the EF's `bounds` reads it (MESITA-2499). */
export type MapBounds = {
  low: { lat: number; lng: number };
  high: { lat: number; lng: number };
};

/**
 * Search map catalog: the Area pool on the visible map, best first
 * (MESITA-2499; MESITA-2379: Google and Mesita places in one ranked set;
 * the guest never picks a source).
 *
 * Web Search posts the camera centre, the visible `bounds` and Families;
 * the zoom decides how wide the set is. No bounds (or a box the EF finds
 * too wide) falls back to the centre inside a fixed 15 km (MESITA-3086).
 * It never posts a count (the operator's four Area sources decide; at most two Google calls per
 * load). `google: true` is web Search saying it CAN render a Google-only
 * stub, and the EF refuses a call without it (MESITA-2337).
 */
/** The EF's `dots`, kept only where id, lat and lng are real: an EF that
 *  predates them (or a bad row) draws no dot rather than one at 0,0. */
function readMapDots(raw: unknown): MapDot[] {
  if (!Array.isArray(raw)) return [];
  const out: MapDot[] = [];
  for (const d of raw) {
    if (!d || typeof d !== "object") continue;
    const { id, lat, lng, premier } = d as Record<string, unknown>;
    if (typeof id !== "string" || typeof lat !== "number" || typeof lng !== "number") continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({ id, lat, lng, premier: premier === true });
  }
  return out;
}

export async function apiFetchNearbyCatalog(
  client: SupabaseClient,
  center: { lat: number; lng: number },
  bounds: MapBounds | null,
  familyKeys: readonly string[] = [],
): Promise<ViewportPlaces> {
  const data = await invokeEF<{
    places: Place[];
    dots?: unknown;
    radiusKm?: number;
    reloadMinKm?: number;
    reloadMinSec?: number;
    reloadIdleSec?: number;
    reloadMinViewportPct?: number;
  }>(client, "consumer-places-list", {
    google: true,
    familyKeys: [...familyKeys],
    lat: center.lat,
    lng: center.lng,
    ...(bounds ? { bounds } : {}),
  });
  return {
    places: (data.places ?? []).map(stripInsecurePhotos),
    dots: readMapDots(data.dots),
    radiusKm:
      typeof data.radiusKm === "number" && Number.isFinite(data.radiusKm)
        ? data.radiusKm
        : undefined,
    reloadMinKm:
      typeof data.reloadMinKm === "number" && Number.isFinite(data.reloadMinKm)
        ? data.reloadMinKm
        : undefined,
    reloadMinSec:
      typeof data.reloadMinSec === "number" &&
      Number.isFinite(data.reloadMinSec)
        ? data.reloadMinSec
        : undefined,
    reloadIdleSec:
      typeof data.reloadIdleSec === "number" &&
      Number.isFinite(data.reloadIdleSec)
        ? data.reloadIdleSec
        : undefined,
    reloadMinViewportPct:
      typeof data.reloadMinViewportPct === "number" &&
      Number.isFinite(data.reloadMinViewportPct)
        ? data.reloadMinViewportPct
        : undefined,
  };
}

// Fetch one fully-enriched place (by uuid or slug) and adapt it into the
// rich PlaceDetail shape the detail modal renders. ONLY A 404 IS A GONE PLACE
// (MESITA-4917): it returns null, and the place routes go Home with `?gone`,
// which un-saves it in this browser. Any other failure (an expired session, a
// 500, the network) throws to the place's error screen, so a blip never
// reads as a deleted place.
export async function apiFetchPlaceDetail(
  client: SupabaseClient,
  idOrSlug: string,
): Promise<PlaceDetail | null> {
  try {
    const { place, tags } = await invokeEF<{
      place: Record<string, unknown>;
      tags?: ResolvedTag[];
    }>(client, "consumer-place-get", { id: idOrSlug }, "Place not found");
    return placeRowToDetail(place, tags);
  } catch (err) {
    if (err instanceof EFError && err.status === 404) return null;
    throw err;
  }
}

/** One place as a list card (MESITA-2683): the row consumer-place-get
 *  returns, for a list swapping a just-created place's Google card for it.
 *  Null when the place cannot be read; a list then keeps the card it has. */
export async function apiFetchPlaceCard(
  client: SupabaseClient,
  id: string,
): Promise<Place | null> {
  try {
    const { place } = await invokeEF<{ place?: Place }>(
      client,
      "consumer-place-get",
      { id },
      "Place not found",
    );
    return place ? cleanPlace(place) : null;
  } catch (err) {
    if (!(err instanceof EFError && err.status === 404)) {
      console.error(`[apiFetchPlaceCard] consumer-get-place failed for "${id}":`, err);
    }
    return null;
  }
}

/** The server's Area breakdown for one place (MESITA-2379). `null` is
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
   *  now, six periods from this hour with an average hour = 1, MESITA-5421; null = no hours). MESITA-5253; absent from an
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

// Per-row state mirrored from atlas-suggest-places — the server's words,
// kept verbatim because they are the wire:
//   - not_in_mesita: Google has it, Mesita doesn't — show "Not on
//     Mesita yet" + nudge users to ping us.
//   - web_listed: Mesita has an unclaimed entry — the basic profile is there.
//   - verified_partner_other / verified_partner_self: a claimed row (the
//     caller's own, in the second case). This app reads neither apart.
type PlacePredictionState =
  | "not_in_mesita"
  | "web_listed"
  | "verified_partner_other"
  | "verified_partner_self";

export type PlacePrediction = {
  placeId: string;
  mainText: string;
  secondaryText: string;
  state: PlacePredictionState;
  /** The row's card (MESITA-2678): on a Google-only row the stub Text Search
   *  sends (MESITA-2325: readable type, price, stars, open now, links), on a
   *  Mesita row the place's own catalog card. */
  card?: Partial<Place>;
  /** Server's answer: did an Enrich run complete (`enriched_at` set)? No
   *  column fallback on this lane, so an older payload reads as
   *  not-enriched (gray understates). */
  enriched?: boolean;
  /** Server's answer: the place's Premier tier, `places.boost_tier`
   *  (MESITA-2925), 0..3; above 0 the pin is red. An older payload without
   *  it (here or on `card`) reads as not Premier (gray understates). */
  boost_tier?: number | null;
  /**
   * Word's second entity (MESITA-1403). Absent = "place" — a place row
   * reads exactly as before. A Location is a region/city from
   * Autocomplete: no membership, no mesitaId, and no coordinates until
   * the anchor resolve on pick (apiResolveLocationAnchor).
   */
  kind?: "place" | "location";
  /** Most specific Google type on a Location row (e.g. "locality"). */
  locationType?: string;
  // Forward-compatible Mesita identity: consumer-suggest-places is adding
  // these to its payload for on-Mesita rows. When present, clients navigate
  // via placeHref(slug ?? id) directly instead of the fuzzy name join.
  mesitaId?: string;
  mesitaSlug?: string;
  lat?: number | null;
  lng?: number | null;
  // `underFloor` (MESITA-2849) retired in MESITA-3086: the Area hides
  // nothing for Popularity, so any pick is card ONE.
};

/** `fast` Autocomplete · `deep` Autocomplete + Text Search, the Search
 *  tab's bar. Google's name is canonical (MESITA-2896): the Mesita Name
 *  mode (`mesita`, MESITA-2883) is gone. */
type SuggestPlacesMode = "fast" | "deep";

/**
 * Name search for the consumer /search bar and pickers.
 * Fast (default) = Autocomplete. Deep = Autocomplete + Text Search.
 * Map Filters never ride this call — power and Family are map-only.
 * Country is always Any: Autocomplete and Text Search do not take a region.
 */
export async function apiSuggestPlaces(
  client: SupabaseClient,
  input: string,
  sessionToken: string,
  origin?: { lat: number; lng: number } | null,
  mode: SuggestPlacesMode = "fast",
): Promise<PlacePrediction[]> {
  const { predictions } = await apiSuggestPlacesWithIdle(
    client,
    input,
    sessionToken,
    origin,
    mode,
  );
  return predictions;
}

/** The same call, plus Word's idle seconds from Discovery › Word
 *  (`name.idleSec`, MESITA-2322): the bar waits that long before it
 *  searches. Null when the EF did not say (an older EF). */
export async function apiSuggestPlacesWithIdle(
  client: SupabaseClient,
  input: string,
  sessionToken: string,
  origin?: { lat: number; lng: number } | null,
  mode: SuggestPlacesMode = "fast",
): Promise<{ predictions: PlacePrediction[]; idleSec: number | null }> {
  const trimmed = input.trim();
  if (trimmed.length < 2) return { predictions: [], idleSec: null };
  const data = await invokeEF<{
    predictions: PlacePrediction[];
    idleSec?: unknown;
  }>(client, "consumer-places-suggest", {
    input: trimmed,
    sessionToken,
    mode,
    ...(origin ? { lat: origin.lat, lng: origin.lng } : {}),
  });
  const idle =
    typeof data.idleSec === "number" && Number.isFinite(data.idleSec)
      ? data.idleSec
      : null;
  return { predictions: data.predictions ?? [], idleSec: idle };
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
