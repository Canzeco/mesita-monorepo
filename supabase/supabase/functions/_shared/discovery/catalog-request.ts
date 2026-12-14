// The Catalog rank's request fields (MESITA-4454, DX-c, L-4): which question
// Home asks (`rankMode`), the shuffle's seed (`shuffleSeed`, one per reload) and
// the point the seed was made at (`seedLat` / `seedLng`, M-a). Pure, so the
// EF validates before any read and the tests pin the 400s.

import { decideNearby } from "../core/geo.ts";
import { isRankMode, type RankMode } from "./pipeline-signals.ts";

export type LatLngPoint = { lat: number; lng: number };

/** `rankMode`, or popular when absent (`undefined` or `null`), with or
 *  without families (MESITA-5181: no Family mode). Anything else that is not
 *  a mode is refused, "family" included, so an old phone build fails loudly. */
export function readRankMode(
  raw: unknown,
): { ok: true; rankMode: RankMode } | { ok: false; got: unknown } {
  if (raw === undefined || raw === null) return { ok: true, rankMode: "popular" };
  return isRankMode(raw) ? { ok: true, rankMode: raw } : { ok: false, got: raw };
}

export const SHUFFLE_SEED_MAX = 2 ** 32 - 1;

/** `shuffleSeed`: an integer 0…2^32 − 1 (0 is valid); absent draws one. */
export function readShuffleSeed(
  raw: unknown,
  draw: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0],
): { ok: true; seed: number; sent: boolean } | { ok: false; got: unknown } {
  if (raw === undefined || raw === null) return { ok: true, seed: draw() >>> 0, sent: false };
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= SHUFFLE_SEED_MAX) {
    return { ok: true, seed: raw, sent: true };
  }
  return { ok: false, got: raw };
}

/** The seed's point (M-a), when both `seedLat` and `seedLng` are a valid
 *  pair; otherwise null and the request's own `lat` / `lng` rank. */
export function readSeedPoint(body: Record<string, unknown>): LatLngPoint | null {
  const d = decideNearby({ lat: body.seedLat, lng: body.seedLng });
  return d.mode === "ok" ? { lat: d.lat, lng: d.lng } : null;
}

/** A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): a picked city is
 *  its centre and a circle that covers it, ranked with the Map and City
 *  lanes (`map`, `mapPremier`) over that circle, never with Nearby or
 *  Popular. `rankMode: "city"` asks that; Home's two modes are unchanged. */
export type CatalogMode = RankMode | "city";

/** `rankMode` with the city mode (MESITA-6912): `city`, else `readRankMode`. */
export function readCatalogMode(
  raw: unknown,
): { ok: true; rankMode: CatalogMode } | { ok: false; got: unknown } {
  return raw === "city" ? { ok: true, rankMode: "city" } : readRankMode(raw);
}

/** A city's circle, in km (MESITA-6912): at least a neighbourhood, at most
 *  a metropolis. The apps' city list carries the radius (default 25 km). */
export const CITY_RADIUS_KM_MIN = 1;
export const CITY_RADIUS_KM_MAX = 100;

/** `radiusKm` for a city rank: a number within the bounds, else refused. */
export function readCityRadiusKm(raw: unknown): { ok: true; km: number } | { ok: false; got: unknown } {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= CITY_RADIUS_KM_MIN && raw <= CITY_RADIUS_KM_MAX
    ? { ok: true, km: raw }
    : { ok: false, got: raw ?? null };
}
