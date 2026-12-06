// Frontend API surface for the Search page — live catalog text search +
// the consumer "Add to Mesita" create flow.
//
// Architectural constraints honoured (same as places.ts):
// - Clients NEVER query the database directly. Every read or write goes
//   through an Edge Function via `supabase.functions.invoke`.
// - Each helper calls exactly one Edge Function.
//
// apiSuggestPlaces already lives in ./places (it backs the search add-place
// picker); re-exported here so the Search surface has a single import
// site for both halves of its search→add pipeline.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";

export {
  apiSuggestPlaces,
  apiSuggestPlacesWithIdle,
  type PlacePrediction,
} from "./places";

/** Where a picked Location lands the camera; viewport decides the zoom. */
export type LocationAnchor = {
  lat: number;
  lng: number;
  viewport: {
    low: { lat: number; lng: number };
    high: { lat: number; lng: number };
  } | null;
};

/**
 * Resolve a picked Location's coordinates — ONE Details call per pick,
 * never per keystroke (MESITA-1403). The map anchor (MESITA-1405)
 * consumes this when a `kind: "location"` row is chosen from the bar.
 */
export async function apiResolveLocationAnchor(
  client: SupabaseClient,
  placeId: string,
): Promise<LocationAnchor> {
  const { anchor } = await invokeEF<{ anchor: LocationAnchor }>(
    client,
    "consumer-places-suggest",
    { anchorPlaceId: placeId },
    "Couldn't open that location right now.",
  );
  return anchor;
}

/** A Google-only place as the Generate dialog previews it (MESITA-2941):
 *  Google's facts and first photo, read live, never stored. */
export type GooglePlacePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoAuthor: string | null;
  mapsUrl: string | null;
  addable: AddVerdict | null;
};

/**
 * One Details call per Generate dialog open, so a guest sees the place
 * before they create it — the photo, category and stars tell two places
 * with one name apart.
 */
export async function apiPreviewGooglePlace(
  client: SupabaseClient,
  placeId: string,
): Promise<GooglePlacePreview> {
  const { preview, addable } = await invokeEF<{
    preview: GooglePlacePreview;
    addable?: AddVerdict;
  }>(
    client,
    "consumer-places-suggest",
    { previewPlaceId: placeId },
    "Couldn't load that place right now.",
  );
  return { ...preview, addable: addable ?? null };
}

/** Whether this guest may add the place (MESITA-4681): the gates Create
 *  applies — signed in, Creation's minimum Google reviews, an Atlas category,
 *  the month's limit. A refusal keeps the preview and turns Generate off. */
export type AddVerdict = {
  canAdd: boolean;
  code: string | null;
  /** The server's English line; the guest reads `reason` (verdictLine). */
  message: string;
  /** Which line, and its numbers (MESITA-5899): `search.generate.verdict.*`
   *  of the catalogs. Absent from an older server. */
  reason?: string;
  values?: Record<string, string | number>;
  monthly: { limit: number; used: number } | null;
};

type CreatedProject = {
  ok: boolean;
  /** False when Mesita already held this Google Place ID: the row opens as is. */
  created?: boolean;
  /** The ugly profile (ready, not Enriched), created now or already there. */
  place: { id: string; slug: string; name: string; state: string };
};

/**
 * Create a Google-only search result on Mesita immediately.
 *
 * Calls consumer-place-create, which runs Create only (dedupe → Google
 * spine → ready row, enriched_at null). Enricher is not queued. The place
 * opens with its three sections, and Views enrich it.
 */
export async function apiCreateProject(
  client: SupabaseClient,
  input: { placeId: string },
): Promise<CreatedProject> {
  // `googlePlaceId` on the wire: `placeId` is reserved for place-row UUIDs
  // platform-wide (MESITA-51 addendum 9).
  return invokeEF<CreatedProject>(
    client,
    "consumer-place-create",
    { googlePlaceId: input.placeId },
    "Couldn't add that place right now.",
  );
}

/** An area around the guest (MESITA-2471): a row under "Around you". */
export type NearbyArea = {
  name: string;
  level: "neighborhood" | "district" | "city";
  lat: number;
  lng: number;
  bounds: { low: { lat: number; lng: number }; high: { lat: number; lng: number } };
};

/** Where the guest stands: the neighbourhood's name and the areas around. */
export type HereAnswer = { name: string | null; areas: NearbyArea[] };

const LEVELS = new Set(["neighborhood", "district", "city"]);

function isNearbyArea(a: unknown): a is NearbyArea {
  if (!a || typeof a !== "object") return false;
  const o = a as Record<string, unknown>;
  const b = o.bounds as NearbyArea["bounds"] | undefined;
  return (
    typeof o.name === "string" &&
    !!o.name.trim() &&
    LEVELS.has(o.level as string) &&
    Number.isFinite(o.lat) &&
    Number.isFinite(o.lng) &&
    !!b &&
    Number.isFinite(b.low?.lat) &&
    Number.isFinite(b.low?.lng) &&
    Number.isFinite(b.high?.lat) &&
    Number.isFinite(b.high?.lng)
  );
}

/**
 * Where the guest stands, for Home's location sheet (MESITA-2466,
 * MESITA-2471): the neighbourhood for the Current location row and the
 * areas for "Around you". One Geocoding call per ~110 m point on the
 * server; the caller keeps the answer for the visit. An empty success
 * (Google had nothing here) is `{ name: null, areas: [] }` so the caller
 * can keep it too; null only when the call failed (ask again next time):
 * a nicety, never an error in the sheet.
 */
export async function apiReverseGeocode(
  client: SupabaseClient,
  point: { lat: number; lng: number },
): Promise<HereAnswer | null> {
  try {
    const res = await invokeEF<{ name?: unknown; areas?: unknown }>(
      client,
      "consumer-geocode-reverse",
      { lat: point.lat, lng: point.lng },
    );
    const name = typeof res.name === "string" && res.name.trim() ? res.name.trim() : null;
    const areas = Array.isArray(res.areas) ? res.areas.filter(isNearbyArea) : [];
    return { name, areas };
  } catch (e) {
    // The server answers "Google had nothing here" as 200 `ok: false`
    // `no_area_name`, which invokeEF throws: that is a final answer, kept.
    if (e instanceof EFError && e.code === "no_area_name") return { name: null, areas: [] };
    return null;
  }
}

/** What Google says about a saved location's pin (MESITA-2501). */
export type PinNames = { suggestedName: string | null; formattedAddress: string | null };

/**
 * Name a pin the guest is placing (MESITA-2500/2501): the colonia (else the
 * municipio, else "city, state") and the street, at the server's ~11 m pin
 * snap. Throws an `EFError` whose `code` says whether to try again
 * (`classifyThrown` in `lib/pin-picker-state.ts`); an answer with neither
 * name is the terminal `no_area_name`.
 */
export async function apiReverseGeocodePin(
  client: SupabaseClient,
  point: { lat: number; lng: number },
): Promise<PinNames> {
  const res = await invokeEF<{ suggestedName?: unknown; formattedAddress?: unknown }>(
    client,
    "consumer-geocode-reverse",
    { lat: point.lat, lng: point.lng, precision: "pin" },
  );
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return { suggestedName: text(res.suggestedName), formattedAddress: text(res.formattedAddress) };
}

/** A verdict's line in the guest's language (MESITA-5899): the catalog's
 *  `search.generate.verdict.<reason>` with the verdict's numbers; a reason
 *  this build does not know, or an older server's answer, reads the
 *  server's own words. */
export function verdictLine(
  t: (key: string, options: Record<string, unknown>) => string,
  verdict: { reason?: string | null; values?: Record<string, string | number> | null; message: string },
): string {
  if (!verdict.reason) return verdict.message;
  return t(`search.generate.verdict.${verdict.reason}`, {
    ...(verdict.values ?? {}),
    defaultValue: verdict.message,
  });
}
