// THE SEARCH MAP'S ONE READ (MESITA-6438): consumer-places-list, imported from
// the old guest web's lib/api/places.ts (`apiFetchNearbyCatalog`, `readMapDots`,
// `MapDot`, `MapBounds`; f89818baa^). The anonymous gate keeps the function
// open and config.toml has `verify_jwt = false`, so it goes out with the
// publishable key and no session. It makes no Google HTTP call
// (_shared/discovery/map-list.ts): the map's Area pool is Mesita's own rows.
//
// Kept beside Search instead of in Home's lib/api/places.ts so the two pages
// own their own reads; the Place shape is Home's.

import type { SupabaseClient } from "@supabase/supabase-js";

import { invokeEF } from "@/lib/api/_invoke";
import { stripInsecurePhotos, type Place } from "@/lib/api/places";
import {
  capabilitiesFrom,
  withoutHiddenProducts,
  type Capabilities,
} from "@/lib/capabilities";
import type { KindFilter } from "./search-pins";

/** A Map dot (MESITA-3980): a ranked place past the pins, where it is and
 *  nothing else ("zoom in here"), never a card. */
export type MapDot = { id: string; lat: number; lng: number; premier: boolean };

/** The visible map, as the EF's `bounds` reads it (MESITA-2499). */
export type MapBounds = {
  low: { lat: number; lng: number };
  high: { lat: number; lng: number };
};

type ViewportPlaces = {
  places: Place[];
  /** Places n+1…m of this view (MESITA-3980): small dots, no card. */
  dots: MapDot[];
  /** Seconds since the last reload before a visitor's move reloads again
   *  (MESITA-2451). The client defaults to 1.5 s until the EF sends it. */
  reloadIdleSec?: number;
  /** Min share of the last-reload screen a move must cover (MESITA-2732). */
  reloadMinViewportPct?: number;
  /** What is on (MESITA-7700): the answer's `capabilities`, the defaults
   *  when it sent none. */
  capabilities: Capabilities;
};

/** The EF's `dots`, kept only where id, lat and lng are real: a bad row
 *  draws no dot rather than one at 0,0. */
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

const finite = (n: unknown): number | undefined =>
  typeof n === "number" && Number.isFinite(n) ? n : undefined;

type NearbyAnswer = {
  places?: Place[];
  dots?: unknown;
  capabilities?: unknown;
  reloadIdleSec?: number;
  reloadMinViewportPct?: number;
};

/** The call alone, its answer untouched: the server keeps it (MESITA-8167,
 *  lib/guide-server.ts), the browser reads it below. */
export function askNearbyCatalog(
  client: SupabaseClient,
  center: { lat: number; lng: number },
  bounds: MapBounds | null,
  familyKeys: readonly string[] = [],
  kind: KindFilter = "all",
): Promise<NearbyAnswer> {
  return invokeEF<NearbyAnswer>(client, "consumer-places-list", {
    google: true,
    familyKeys: [...familyKeys],
    lat: center.lat,
    lng: center.lng,
    ...(bounds ? { bounds } : {}),
    ...(kind === "all" ? {} : { kind }),
  });
}

/** The answer's rows as a page may show them. */
export function cleanNearbyPlaces(
  places: readonly Place[] | undefined,
  capabilities: Capabilities,
): Place[] {
  return (places ?? []).map((p) =>
    withoutHiddenProducts(stripInsecurePhotos(p), capabilities),
  );
}

/**
 * The Area pool on the visible map, best first (MESITA-2499). Posts the
 * camera centre, the visible `bounds` and the family keys; the zoom decides
 * how wide the set is. It never posts a count: the operator's cap decides,
 * so the answer is never a complete list and Search says nothing about
 * totals. `google: true` is required (the EF answers 400 without it); the
 * Google-only rows it lets through are dropped by the caller.
 */
export async function apiFetchNearbyCatalog(
  client: SupabaseClient,
  center: { lat: number; lng: number },
  bounds: MapBounds | null,
  familyKeys: readonly string[] = [],
  /** The quick filter (MESITA-8161); the server filters before its cap. */
  kind: KindFilter = "all",
): Promise<ViewportPlaces> {
  const data = await askNearbyCatalog(client, center, bounds, familyKeys, kind);
  const capabilities = capabilitiesFrom(data.capabilities);
  return {
    places: cleanNearbyPlaces(data.places, capabilities),
    // Premier hidden (MESITA-7700): no dot is a Premier dot.
    dots: readMapDots(data.dots).map((d) =>
      capabilities.premier ? d : { ...d, premier: false },
    ),
    capabilities,
    reloadIdleSec: finite(data.reloadIdleSec),
    reloadMinViewportPct: finite(data.reloadMinViewportPct),
  };
}
