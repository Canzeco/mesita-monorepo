// THE NAME PIPELINE'S GOOGLE I/O (MESITA-2987, split out of name-pipeline.ts):
// the two Google calls the Name pipeline makes (Autocomplete, Text Search)
// and the classifiers that read their rows. The pipeline's stamp against
// Mesita's catalog is name-stamp.ts, its merge and order name-lane.ts, its
// searches name-search.ts, its wire name-pipeline.ts (MESITA-7037).

import {
  classifyGoogleError,
  friendlyGoogleError,
  GOOGLE_PLACES_AUTOCOMPLETE_URL,
  GOOGLE_PLACES_TEXT_SEARCH_URL,
  stripPlacesPrefix,
} from "../integrations/google/google-places.ts";
import { googleFetch } from "../integrations/google/google-fetch.ts";
import {
  applyPlacesAutocompleteRegion,
  applyPlacesTextSearchRegion,
} from "./sourcing.ts";
import { evaluatePlaceForMap } from "./map-engine.ts";
import {
  type GoogleHit,
  googleHitFromPlace,
  type GooglePlaceListing,
  LISTING_FIELD_MASK,
} from "../places/google-listing.ts";
import { googleStub } from "./google-stub.ts";
import type { LaneItem, LaneKind } from "./name-lane.ts";
import { errorMessage } from "../core/errors.ts";

const GOOGLE_TEXT_MAX = 20;

// Autocomplete (New) marks regions, cities and areas with these types.
// administrative_area_level_* matches by prefix. An establishment marker
// wins outright: a place carries "establishment"/"point_of_interest" next
// to its specific types, while a locality is political/geocode-family only.
const LOCATION_TYPE_MARKERS = new Set([
  "locality",
  "postal_code",
  "political",
  "geocode",
]);
const ESTABLISHMENT_TYPE_MARKERS = new Set([
  "establishment",
  "point_of_interest",
]);

/**
 * Classify an Autocomplete row from the `types` the response already
 * carries — never a Details call while typing. Missing/empty types read
 * as "place", so an unexpected payload behaves exactly as today.
 */
export function classifyPredictionKind(
  types?: readonly string[] | null,
): LaneKind {
  if (!Array.isArray(types) || types.length === 0) return "place";
  let location = false;
  for (const t of types) {
    if (ESTABLISHMENT_TYPE_MARKERS.has(t)) return "place";
    if (
      LOCATION_TYPE_MARKERS.has(t) ||
      t.startsWith("administrative_area_level_")
    ) {
      location = true;
    }
  }
  return location ? "location" : "place";
}

/**
 * What a Google-only row becomes after the type gate: a Place when it
 * clears, a Location when its type is not Mesita's and the caller takes
 * Locations (MESITA-2778), else nothing.
 */
export function gatedGoogleKind(
  gate: { eligible: boolean; code?: string },
  locations: boolean,
): LaneKind | null {
  if (gate.eligible) return "place";
  if (locations && gate.code === "family_not_eligible") return "location";
  return null;
}

/**
 * Display type for a Location row: the most specific type. Google orders
 * most-specific first; "political"/"geocode" are blanket markers, so the
 * first type outside them names the entity ("locality", "neighborhood").
 */
export function locationTypeOf(
  types?: readonly string[] | null,
): string | undefined {
  if (!Array.isArray(types) || types.length === 0) return undefined;
  for (const t of types) {
    if (t !== "political" && t !== "geocode") return t;
  }
  return types[0];
}

/** The envelope for a Google call that never answered or answered with an
 *  unreadable body. Text Search returns it too (MESITA-2894): a failure is
 *  never an empty lane, so deep mode can tell "Google is down" from "Google
 *  found nothing". */
const GOOGLE_UNREACHABLE_ENVELOPE: Readonly<Record<string, unknown>> = Object.freeze({
  ok: false,
  code: "google_unreachable",
  error: "Search is unavailable right now. Try again.",
});

// A network failure or an unreadable body is an error envelope like any
// Google error, never a throw: in fast mode a throw escaped the handler as a
// CORS-less 500, and in deep mode it rejected the whole Promise.all even
// though Deep treats a failed Autocomplete lane as empty (MESITA-2855).
export async function fetchAutocomplete(
  input: string,
  sessionToken: string,
  apiKey: string,
  origin: { lat: number; lng: number } | null,
): Promise<{ predictions: LaneItem[]; errorEnvelope?: Record<string, unknown> }> {
  const body: Record<string, unknown> = { input, sessionToken };
  applyPlacesAutocompleteRegion(body, origin);
  let r: Response;
  let data: {
    suggestions?: Array<{
      placePrediction?: {
        placeId: string;
        structuredFormat?: {
          mainText?: { text?: string };
          secondaryText?: { text?: string };
        };
        text?: { text?: string };
        types?: string[];
      };
    }>;
  };
  try {
    r = await googleFetch(GOOGLE_PLACES_AUTOCOMPLETE_URL, { apiKey, body });
    if (!r.ok) {
      const text = await r.text();
      const code = classifyGoogleError(r.status, text);
      return {
        predictions: [],
        errorEnvelope: {
          ok: false,
          code,
          error: friendlyGoogleError(code, r.status, text),
          httpStatus: r.status,
        },
      };
    }
    data = await r.json();
  } catch (err) {
    console.error(
      "[name-pipeline] autocomplete unreachable:",
      errorMessage(err),
    );
    return { predictions: [], errorEnvelope: GOOGLE_UNREACHABLE_ENVELOPE };
  }
  const predictions = (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map<LaneItem>((p) => {
      const kind = classifyPredictionKind(p.types);
      return {
        placeId: stripPlacesPrefix(p.placeId),
        mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
        secondaryText: p.structuredFormat?.secondaryText?.text ?? "",
        state: "not_in_mesita",
        ...(kind === "location"
          ? { kind, locationType: locationTypeOf(p.types) }
          : {}),
      };
    })
    .filter((p) => p.placeId && p.mainText);
  return { predictions };
}

export async function fetchTextSearch(
  input: string,
  apiKey: string,
  origin: { lat: number; lng: number } | null,
  limit: number,
  locations = false,
  seen?: Map<string, GoogleHit>,
): Promise<{ items: LaneItem[]; errorEnvelope?: Record<string, unknown> }> {
  const body: Record<string, unknown> = {
    textQuery: input,
    maxResultCount: Math.min(GOOGLE_TEXT_MAX, Math.max(1, limit)),
  };
  applyPlacesTextSearchRegion(body, origin);
  let r: Response;
  try {
    r = await googleFetch(GOOGLE_PLACES_TEXT_SEARCH_URL, {
      apiKey,
      // The listing mask (MESITA-2325): Text Search bills the same
      // Pro/Enterprise tiers, and `rating` already puts the call on
      // Enterprise, so the card's other fields add no spend.
      fieldMask: LISTING_FIELD_MASK,
      body,
    });
  } catch (err) {
    console.error(
      "[name-pipeline] text search threw:",
      err instanceof Error ? err.message : err,
    );
    return { items: [], errorEnvelope: GOOGLE_UNREACHABLE_ENVELOPE };
  }
  if (!r.ok) {
    const t = await r.text();
    const code = classifyGoogleError(r.status, t);
    const error = friendlyGoogleError(code, r.status, t);
    console.error("[name-pipeline] text search:", error);
    return {
      items: [],
      errorEnvelope: { ok: false, code, error, httpStatus: r.status },
    };
  }
  let data: { places?: GooglePlaceListing[] };
  try {
    data = await r.json();
  } catch (err) {
    console.error(
      "[name-pipeline] text search body:",
      errorMessage(err),
    );
    return { items: [], errorEnvelope: GOOGLE_UNREACHABLE_ENVELOPE };
  }
  const out: LaneItem[] = [];
  for (const p of data.places ?? []) {
    const hit = googleHitFromPlace(p);
    if (!hit.placeId || !hit.name) continue;
    seen?.set(hit.placeId, hit);
    const kind = gatedGoogleKind(
      evaluatePlaceForMap(hit.primaryType),
      locations,
    );
    if (!kind) continue;
    if (kind === "location") {
      out.push({
        placeId: hit.placeId,
        mainText: hit.name,
        secondaryText: hit.address,
        state: "not_in_mesita",
        kind,
        locationType: hit.primaryType ?? undefined,
        lat: hit.lat,
        lng: hit.lng,
        businessStatus: hit.businessStatus,
      });
      if (out.length >= limit) break;
      continue;
    }
    out.push({
      placeId: hit.placeId,
      mainText: hit.name,
      secondaryText: hit.address,
      state: "not_in_mesita",
      lat: hit.lat,
      lng: hit.lng,
      businessStatus: hit.businessStatus,
      reviewCount: hit.reviewCount,
      rating: hit.rating,
      // The same Google-only card Text Search sends, so a typed pick opens a
      // draft as rich as a Feed card's (MESITA-2325).
      card: googleStub(hit, null),
    });
    if (out.length >= limit) break;
  }
  return { items: out };
}
