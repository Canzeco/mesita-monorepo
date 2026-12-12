// consumer-geocode-reverse's naming (MESITA-5448): the snapped point,
// the isolate cache, the one Google Geocoding call and the reply, once the
// index has read the point.

import { json } from "../core/http.ts";
import { readGooglePlacesKey } from "../integrations/google/google-places.ts";
import { googleFetch } from "../integrations/google/google-fetch.ts";
import {
  cacheKey,
  geocodeStatus,
  type NearbyArea,
  pickAreaName,
  pickFormattedAddress,
  pickNearbyAreas,
  pickSuggestedName,
  reverseGeocodeUrl,
  snapPoint,
} from "../integrations/google/reverse-geocode.ts";

/** What one snapped point answers. Null = Google had none. */
type Answer = {
  name: string | null;
  areas: NearbyArea[];
  suggestedName: string | null;
  formattedAddress: string | null;
};

/** Snapped point → answer. Bounded, oldest out. */
const cache = new Map<string, Answer>();
const CACHE_MAX = 2000;
const GEOCODE_TIMEOUT_MS = 4000;

/** Names one point: a cached answer, else Google's. */
export async function namePoint(point: { lat: number; lng: number }): Promise<Response> {
  const snapped = snapPoint(point.lat, point.lng);
  const key = cacheKey(snapped);
  const kept = cache.get(key);
  if (kept) return reply(kept);

  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return keyRes.response;

  let payload: unknown;
  try {
    const res = await googleFetch(reverseGeocodeUrl(snapped, keyRes.key), {
      timeoutMs: GEOCODE_TIMEOUT_MS,
    });
    payload = await res.json();
  } catch (err) {
    console.error(
      "[consumer-geocode-reverse] google:",
      err instanceof Error ? err.message : err,
    );
    return json({ ok: false, code: "google_unreachable", error: "Google could not be reached. Try again." }, 502);
  }

  const status = geocodeStatus(payload);
  if (status !== "OK" && status !== "ZERO_RESULTS") {
    // REQUEST_DENIED means the key lacks the Geocoding API; never cached.
    const message = (payload as { error_message?: unknown })?.error_message;
    console.error(
      `[consumer-geocode-reverse] google status ${status}`,
      typeof message === "string" ? message : "",
    );
    return json({
      ok: false,
      code: `google_${status.toLowerCase()}`,
      error: `Google could not name this point (${status}).`,
    }, 502);
  }

  const answer: Answer = {
    name: pickAreaName(payload),
    areas: pickNearbyAreas(payload),
    suggestedName: pickSuggestedName(payload),
    formattedAddress: pickFormattedAddress(payload),
  };
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, answer);
  return reply(answer);
}

/** An answer is useful with a name or an area (MESITA-2466). */
function reply(answer: Answer): Response {
  const { name, areas, suggestedName, formattedAddress } = answer;
  const useful = Boolean(name || areas.length > 0);
  return useful
    ? json({ ok: true, name, areas, suggestedName, formattedAddress })
    : json({ ok: false, code: "no_area_name" });
}
