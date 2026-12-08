import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

import type { Question } from "./families";
import type { OfferInput } from "@/generated/shared/lib/offers";
import { isPremierPlace, premierLabel } from "@/generated/shared/premier";

import type { Area, CatalogPlace, Point } from "./model";

// Every answer here is a tolerant reader: the id is needed, the rest may go.

const text = z.string().nullish().catch(null);
const number = z.coerce.number().nullish().catch(null);
const orNull = <T,>(v: T | null | undefined): T | null => v ?? null;

/** The web's isGoogleOnlyPlace. */
const googleOnly = (p: { googleOnly?: boolean; from_google?: boolean }) => p.googleOnly === true || p.from_google === true;

const percent = z.coerce.number().nullish().catch(null);

/** A list row's offers (_shared/business/payments.ts ListRowOffers). */
const offersSchema = z
  .object({
    sell: z.array(z.string()).catch([]),
    cashback_pct: percent,
    cashback_flat: z.boolean().optional().catch(undefined),
    welcome_pct: percent,
    returning_pct: percent,
    voucher_pct: z.record(z.string(), z.number()).nullish().catch(null),
    // MESITA-5158: Admin › Offers' preview order (previewVoucherOf reads it).
    preview_order: z.array(z.string()).nullish().catch(null),
  })
  .nullish()
  .catch(null)
  .transform((o): OfferInput | null => o ?? null);

/** The server's score parts, for the temporary score label (MESITA-4449). */
const areaSchema = z
  .object({
    final: percent,
    google: percent,
    foursquare: z.object({ boost: percent }).nullish().catch(null),
    signals: z.object({ proximity: percent }).catch({ proximity: null }),
    premierBoost: percent,
    selectedFactor: percent,
    timing: z.number().optional().catch(undefined),
  })
  .nullish()
  .catch(null)
  .transform(
    (a): Area | null =>
      a
        ? {
            final: orNull(a.final),
            // Absent stays absent: the web prints no Google row then, and "n/a" for a null.
            google: a.google,
            foursquare: a.foursquare ? { boost: orNull(a.foursquare.boost) } : null,
            signals: { proximity: orNull(a.signals.proximity) },
            premierBoost: orNull(a.premierBoost),
            selectedFactor: orNull(a.selectedFactor),
            // Absent stays absent: no Timing rows then, as on the web.
            timing: a.timing,
          }
        : null,
  );

export const placeSchema = z
  .object({
    id: z.string(),
    slug: text,
    name: text,
    category: text,
    category_label: text,
    photos: z.array(z.string()).catch([]),
    price_level: number,
    price_range: text,
    google_stars_overall: number,
    google_review_count: number,
    google_rating: number,
    google_count: number,
    hours: z.unknown().optional(),
    open_now: z.boolean().nullish().catch(null),
    opens_at: text,
    closes_at: text,
    timezone: text,
    zone: text,
    distance_km: number,
    boost_tier: number,
    ad: z.boolean().optional().catch(false),
    reservations_enabled: z.boolean().nullish().catch(null),
    phone: text,
    lat: number,
    lng: number,
    google_place_id: text,
    googleOnly: z.boolean().optional().catch(false),
    from_google: z.boolean().optional().catch(false),
    offers: offersSchema,
    // MESITA-5134: the row's one Prepay flag, carried into its offers.
    vouchers_on_sale: z.boolean().optional().catch(undefined),
    area: areaSchema,
    lane: text,
    // MESITA-5226: Home's like bar; anything malformed reads as none. The
    // lead's name and each face's initials since MESITA-5717 (the wire of
    // MESITA-5601); an older answer without them reads as null.
    likes: z
      .object({
        total: z.number(),
        faces: z.array(
          z.object({
            avatarUrl: z.string().nullable().catch(null),
            sex: z.enum(["female", "male", "other"]).nullable().catch(null),
            age: z.number().nullable().catch(null),
            initials: z.string().nullish().transform((v) => v ?? null).catch(null),
          }),
        ),
        lead: z
          .object({ name: z.string() })
          .nullish()
          .transform((v) => v ?? null)
          .catch(null),
      })
      .nullish()
      .catch(null),
  })
  .transform(
    (p): CatalogPlace => ({
      id: p.id,
      slug: orNull(p.slug),
      name: p.name ?? "",
      category: p.category_label ?? p.category ?? null,
      googleType: orNull(p.category),
      // The web's cardPhoto: the first photo, never one for a Google-only row.
      // The web keeps https photos only (stripInsecurePhotos).
      photo: googleOnly(p) ? null : (p.photos.find((u) => u.startsWith("https://")) ?? null),
      priceLevel: orNull(p.price_level),
      priceRange: orNull(p.price_range),
      rating: p.google_rating ?? orNull(p.google_stars_overall),
      reviews: p.google_count ?? orNull(p.google_review_count),
      hours: p.hours,
      openNow: orNull(p.open_now),
      opensAt: orNull(p.opens_at),
      closesAt: orNull(p.closes_at),
      timezone: orNull(p.timezone),
      zone: orNull(p.zone),
      distanceKm: orNull(p.distance_km),
      // The web's isPremierPlace: tier 1 or 2 only.
      isPremier: isPremierPlace({ boost_tier: p.boost_tier }),
      isAd: p.ad === true,
      reservable: p.reservations_enabled === true && (p.phone ?? "").trim() !== "",
      lat: orNull(p.lat),
      lng: orNull(p.lng),
      googleOnly: googleOnly(p),
      // The web's googlePlaceIdOf: the Google id, else the slug.
      googleId: (p.google_place_id ?? p.slug)?.trim() || null,
      offers: p.offers && typeof p.vouchers_on_sale === "boolean" ? { ...p.offers, vouchers_on_sale: p.vouchers_on_sale } : p.offers,
      area: p.area,
      lane: orNull(p.lane),
      likes: p.likes && p.likes.total > 0 && p.likes.faces.length > 0 ? p.likes : null,
    }),
  );

const ids = z.array(z.string()).catch([]);

export const rankSchema = z.object({
  order: z.array(z.string()),
  adIds: ids,
  laneOf: z.record(z.string(), z.string()).catch({}),
  /** Each batch round's length in `order` (MESITA-5429): every later page
   *  is the next round. Empty from an older EF: pages of PAGE. */
  weaves: z.array(z.number().int().positive()).catch([]),
  places: z.array(placeSchema),
  /** Each page-1 id's rank before the shuffle, for the score label (it can
   *  exceed the page size: the first screen draws from deeper weaves). */
  preShuffle: z.record(z.string(), z.number()).catch({}),
  /** Discovery's Score overlay switch (MESITA-4757); absent is on, as on the web. */
  showScores: z.boolean().optional().catch(undefined),
});
export type CatalogRank = z.infer<typeof rankSchema>;

const ask = (point: Point, question: Question) => ({
  lat: point.lat,
  lng: point.lng,
  rankMode: question.rankMode,
  ...(question.familyKeys.length > 0 ? { familyKeys: question.familyKeys } : {}),
});

/** What a rank holds for one reload (MESITA-5170, `reload.ts`). */
export type RankEntry = { seed: number; seen: readonly string[]; point: Point };

/** A read: ranks every place from a point; the first page comes with cards.
 *  The reload's seed, its point and its seen list ride along, so every rank
 *  of one reload returns the same order (MESITA-5170). */
export function rankCatalog(
  point: Point,
  question: Question,
  entry: RankEntry,
  signal?: AbortSignal,
): Promise<CatalogRank> {
  const body = {
    ...ask(point, question),
    shuffleSeed: entry.seed,
    seedLat: entry.point.lat,
    seedLng: entry.point.lng,
    ...(entry.seen.length > 0 ? { seen: [...entry.seen] } : {}),
    seenV: 2,
  };
  return callEdge("consumer-catalog-list", body, rankSchema, { signal });
}

/** A read: the cards of ranked ids, in that order. Nothing is ranked again. */
export async function fillCatalog(
  point: Point,
  question: Question,
  rank: CatalogRank,
  fill: string[],
  signal?: AbortSignal,
) {
  const body = {
    ...ask(point, question),
    fill,
    adIds: rank.adIds.filter((id) => fill.includes(id)),
    laneOf: Object.fromEntries(Object.entries(rank.laneOf).filter(([id]) => fill.includes(id))),
  };
  const answer = await callEdge("consumer-catalog-list", body, z.object({ places: z.array(placeSchema) }), { signal });
  return answer.places;
}

const mapSchema = z.object({
  places: z.array(placeSchema).catch([]),
  dots: z.array(z.unknown()).catch([]),
  reloadIdleSec: number,
  reloadMinViewportPct: number,
});

export type MapDot = { id: string; lat: number; lng: number; premier: boolean };
/** The web's MapBounds: the visible map's corners. */
export type MapBounds = { low: Point; high: Point };
export type MapAnswer = {
  places: CatalogPlace[];
  dots: MapDot[];
  /** When a guest's pan reloads (MESITA-2451, MESITA-2732); null = the web's defaults. */
  reloadIdleSec: number | null;
  reloadMinViewportPct: number | null;
};

/** Search's map. The same read the web map makes: the sight, the visible
 *  map, and the families that are on. Google-only rows are dropped, as the
 *  web's: the pins and the rail hold Mesita places alone. */
export async function listPlaces(
  point: Point,
  familyKeys: readonly string[],
  bounds: MapBounds | null,
  signal?: AbortSignal,
): Promise<MapAnswer> {
  const answer = await callEdge(
    "consumer-places-list",
    {
      google: true,
      familyKeys: [...familyKeys],
      lat: point.lat,
      lng: point.lng,
      ...(bounds ? { bounds } : {}),
    },
    mapSchema,
    { signal },
  );
  const dots = answer.dots.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const dot = raw as { id?: unknown; lat?: unknown; lng?: unknown; premier?: unknown };
    if (typeof dot.id !== "string" || typeof dot.lat !== "number" || typeof dot.lng !== "number") return [];
    if (!Number.isFinite(dot.lat) || !Number.isFinite(dot.lng)) return [];
    return [{ id: dot.id, lat: dot.lat, lng: dot.lng, premier: dot.premier === true }];
  });
  return {
    // A created place keeps its real id; only Google's own rows ("g:") go.
    places: answer.places.filter((p) => !(p.googleOnly && p.id.startsWith("g:"))),
    dots,
    reloadIdleSec: answer.reloadIdleSec ?? null,
    reloadMinViewportPct: answer.reloadMinViewportPct ?? null,
  };
}

/** `truncated`: the server cut the list at its cap (SAVED_CAP, 100), so a
 *  place missing from it may still be saved; as on the web, only `true` counts. */
export type SavedPlaces = { ids: string[]; places: CatalogPlace[]; truncated: boolean };

export const savedSchema = z.object({
  ids,
  places: z.array(placeSchema).catch([]),
  truncated: z.boolean().catch(false),
});

/** A read, members only: my saves, newest first. */
export function listSaved(signal?: AbortSignal): Promise<SavedPlaces> {
  return callEdge("consumer-saved-places-list", {}, savedSchema, { signal });
}

/** A mutation with no request id: the same save twice is one save. */
export async function setSaved(placeId: string, on: boolean): Promise<void> {
  const body = { kind: "saved", place_id: placeId, on };
  await callEdge("consumer-activity-track", body, z.object({}), { mutation: true });
}

/** A mutation with no request id: one row per guest and place. Members only. */
export async function recordShare(placeId: string): Promise<void> {
  await callEdge("consumer-place-share-track", { place_id: placeId }, z.object({}), { mutation: true });
}

/** MESITA-5060: the guest's share code, `?s=<code>` on every link they share. Members only. */
export async function getShareCode(): Promise<string> {
  const res = await callEdge("consumer-share-code-get", {}, z.object({ code: z.string() }));
  return res.code;
}

const suggestionSchema = z.object({
  placeId: z.string(),
  mainText: z.string(),
  secondaryText: text,
  kind: text,
  state: text,
  mesitaId: text,
  mesitaSlug: text,
  boost_tier: number,
  card: z.unknown().optional(),
  lat: number,
  lng: number,
  locationType: text,
});

export type Suggestion = {
  placeId: string;
  mainText: string;
  secondaryText: string | null;
  kind: string | null;
  /** The Mesita place it is, when it is one. */
  mesitaId: string | null;
  /** The web's predictionOnMesita: a Mesita id or slug, or any state but not-in-Mesita. */
  onMesita: boolean;
  premier: boolean;
  /** The Premier plan's name for the spoken label, or null. */
  premierName: string | null;
  point: Point | null;
  locationType: string | null;
  /** The Mesita card the server sent with it, for a pick outside the map's set. */
  card: CatalogPlace | null;
};

function cardOf(raw: unknown): { place: CatalogPlace; tier: number | null } | null {
  const parsed = placeSchema.safeParse(raw);
  if (!parsed.success) return null;
  const tier = (raw as { boost_tier?: unknown }).boost_tier;
  return { place: parsed.data, tier: typeof tier === "number" ? tier : null };
}

export type SuggestAnswer = { rows: Suggestion[]; idleSec: number | null };

/** Every suggestion the bar can show, a place or a location, biased to the
 *  map's sight (the web's deep search). */
export async function suggestPlaces(
  input: string,
  sessionToken: string,
  origin: Point | null,
  signal?: AbortSignal,
  /** "fast" for Pay's search, as the web's PayPick asked (MESITA-6293). */
  mode: "deep" | "fast" = "deep",
): Promise<SuggestAnswer> {
  const answer = await callEdge(
    "consumer-places-suggest",
    { input, sessionToken, mode, ...(origin ? { lat: origin.lat, lng: origin.lng } : {}) },
    z.object({ predictions: z.array(suggestionSchema), idleSec: number }),
    { signal },
  );
  return {
    idleSec: answer.idleSec ?? null,
    rows: answer.predictions.map((row) => {
      // The card the server sent, parsed once (MESITA-5987).
      const card = cardOf(row.card);
      return {
        placeId: row.placeId,
        mainText: row.mainText,
        secondaryText: row.secondaryText ?? null,
        kind: row.kind ?? null,
        mesitaId: row.mesitaId ?? null,
        onMesita: Boolean(row.mesitaId || row.mesitaSlug) || row.state !== "not_in_mesita",
        premier: isPremierPlace({ boost_tier: row.boost_tier ?? card?.tier ?? null }),
        premierName: premierLabel(row.boost_tier ?? card?.tier ?? null),
        locationType: row.locationType ?? null,
        card: card?.place ?? null,
        point: row.lat !== null && row.lat !== undefined && row.lng !== null && row.lng !== undefined ? { lat: row.lat, lng: row.lng } : null,
      };
    }),
  };
}

/** A read that costs a Google lookup: members only, as on the web. Ranked
 *  around `origin` (the web's apiSuggestPlaces bias). */
export async function suggestLocations(input: string, sessionToken: string, origin: Point, signal?: AbortSignal) {
  const answer = await callEdge(
    "consumer-places-suggest",
    { input, sessionToken, mode: "fast", lat: origin.lat, lng: origin.lng },
    z.object({ predictions: z.array(suggestionSchema) }),
    { signal },
  );
  return answer.predictions.filter((p) => p.kind === "location");
}

/** A read, once per pick: the chosen location's point and, when Google has
 *  one, its extent. `sessionToken` is the search the pick ends, when there
 *  was one. */
export async function resolveLocation(placeId: string, sessionToken?: string): Promise<Point & { viewport: MapBounds | null }> {
  const corner = z.object({ lat: z.number(), lng: z.number() });
  const answer = await callEdge(
    "consumer-places-suggest",
    { anchorPlaceId: placeId, ...(sessionToken ? { sessionToken } : {}) },
    z.object({
      anchor: z.object({
        lat: z.number(),
        lng: z.number(),
        viewport: z.object({ low: corner, high: corner }).nullish().catch(null),
      }),
    }),
  );
  return { lat: answer.anchor.lat, lng: answer.anchor.lng, viewport: answer.anchor.viewport ?? null };
}

export type PlacePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  /** Google requires the photo's author next to it. */
  photoAuthor: string | null;
  canAdd: boolean;
  /** The server's English line; the guest reads `reason` (verdictKey). */
  message: string;
  /** Which `search.generate.verdict.*` line, and its numbers (MESITA-5899):
   *  a refusal's why, or an allowed add's month ("month_left"). */
  reason: string | null;
  values: Record<string, string | number>;
};

/** The guest's line for a verdict (the web's verdictLine): its catalog key
 *  and values, the server's own words when this build does not know it. */
export function verdictLine(
  t: (key: string, values: Record<string, unknown>) => string,
  v: Pick<PlacePreview, "reason" | "values" | "message">,
): string {
  if (!v.reason) return v.message;
  return t(`search.generate.verdict.${v.reason}`, { ...v.values, defaultValue: v.message });
}

/** Google's facts for one place, before it is created. */
export async function previewGooglePlace(placeId: string, signal?: AbortSignal): Promise<PlacePreview> {
  const answer = await callEdge(
    "consumer-places-suggest",
    { previewPlaceId: placeId },
    z.object({
      preview: z.object({
        name: z.string().catch(""),
        address: text,
        category: text,
        rating: number,
        reviewCount: number,
        photoUrl: text,
        photoAuthor: text,
      }),
      addable: z
        .object({
          canAdd: z.boolean().catch(true),
          message: z.string().catch(""),
          reason: z.string().nullish().catch(null),
          values: z.record(z.string(), z.union([z.string(), z.number()])).nullish().catch(null),
        })
        .nullish()
        .catch(null),
    }),
    { signal },
  );
  return {
    name: answer.preview.name,
    address: answer.preview.address ?? null,
    category: answer.preview.category ?? null,
    rating: answer.preview.rating ?? null,
    reviewCount: answer.preview.reviewCount ?? null,
    photoUrl: answer.preview.photoUrl ?? null,
    photoAuthor: answer.preview.photoAuthor ?? null,
    canAdd: answer.addable?.canAdd ?? true,
    message: answer.addable?.message ?? "",
    reason: answer.addable?.reason ?? null,
    values: answer.addable?.values ?? {},
  };
}

export type SavedPin = {
  id: string;
  lat: number;
  lng: number;
  name: string;
  line: string | null;
  /** `name` is the guest's own edit, not Google's suggestion (the pin
   *  picker, MESITA-5388); `suggestedName` is kept alongside it. Omitted
   *  (a search pick) means `name` IS the suggestion, as before. */
  nameEdited?: boolean;
  suggestedName?: string | null;
  /** The list's own: the guest named it (a customName), so a ninth save
   *  never drops it. */
  named?: boolean;
};

export type PinNames = { suggestedName: string | null; formattedAddress: string | null };

/** What Google says about a dropped pin: the colonia (or city) and the
 *  street, at the server's ~11 m pin snap (the web's apiReverseGeocodePin). */
export async function reverseGeocodePin(point: Point, signal?: AbortSignal): Promise<PinNames> {
  const answer = await callEdge(
    "consumer-geocode-reverse",
    { lat: point.lat, lng: point.lng, precision: "pin" },
    z.object({ suggestedName: text, formattedAddress: text }),
    { signal },
  );
  return { suggestedName: answer.suggestedName ?? null, formattedAddress: answer.formattedAddress ?? null };
}

/** The neighbourhood the guest stands in, for "Current location · Distrito
 *  Tec" (the web's apiReverseGeocode/useHere). Null when Google has no name
 *  there (the server's `no_area_name`), a final answer. */
export async function reverseGeocodeHere(point: Point, signal?: AbortSignal): Promise<string | null> {
  try {
    const answer = await callEdge("consumer-geocode-reverse", { lat: point.lat, lng: point.lng }, z.object({ name: text }), { signal });
    return answer.name?.trim() || null;
  } catch (err) {
    if (err instanceof EdgeError && err.code === "no_area_name") return null;
    throw err;
  }
}

const pinSchema = z.object({
  id: z.string(),
  lat: z.number(),
  lng: z.number(),
  suggestedName: z.string().nullish().catch(null),
  customName: z.string().nullish().catch(null),
  formattedAddress: z.string().nullish().catch(null),
});

function pinName(row: z.infer<typeof pinSchema>): string {
  const custom = row.customName?.trim();
  const suggested = row.suggestedName?.trim();
  return custom || suggested || "Saved location";
}

/** The signed-in guest's pins, newest first. */
export async function listSavedPins(signal?: AbortSignal): Promise<SavedPin[]> {
  const answer = await callEdge(
    "consumer-saved-locations-list",
    {},
    z.object({ locations: z.array(pinSchema).catch([]) }),
    { signal },
  );
  return answer.locations.map((row) => ({
    id: row.id,
    lat: row.lat,
    lng: row.lng,
    name: pinName(row),
    line: row.formattedAddress?.trim() || null,
    named: Boolean(row.customName?.trim()),
  }));
}

/** At most this many pins (the server's SAVED_LOCATIONS_MAX). */
export const SAVED_PINS_MAX = 8;

/** Which pin a new save drops, as the web's evictionFor: the oldest one the
 *  guest never named that is not the active location. Null when the list
 *  has room; undefined when it is full of named pins (the save waits for the
 *  guest to remove one). The list is newest first. */
export function pinToDrop(list: readonly SavedPin[], active: Point | null | undefined): SavedPin | null | undefined {
  if (list.length < SAVED_PINS_MAX) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const pin = list[i];
    const isActive = active != null && pin.lat === active.lat && pin.lng === active.lng;
    if (!pin.named && !isActive) return pin;
  }
  return undefined;
}

/** Save a confirmed pin and put it first. The server refuses a ninth pin
 *  (409 full): the caller drops one first (useSavePin). */
export function savePin(pin: SavedPin): Promise<unknown> {
  return callEdge(
    "consumer-location-save",
    {
      op: "upsert",
      front: true,
      location: {
        id: pin.id,
        lat: pin.lat,
        lng: pin.lng,
        suggestedName: pin.nameEdited ? (pin.suggestedName ?? null) : pin.name,
        customName: pin.nameEdited ? pin.name : null,
        formattedAddress: pin.line,
        nameEdited: pin.nameEdited ?? false,
        namedAt: Date.now(),
        needsName: false,
        unconfirmed: false,
        legacyName: null,
      },
    },
    z.object({ ok: z.boolean().optional() }).passthrough(),
    { mutation: true },
  );
}

/** Delete a saved pin (the web's apiRemoveSavedLocation); an unknown id is a no-op. */
export function removePin(id: string): Promise<unknown> {
  return callEdge(
    "consumer-location-save",
    { op: "remove", id },
    z.object({ ok: z.boolean().optional() }).passthrough(),
    { mutation: true },
  );
}
