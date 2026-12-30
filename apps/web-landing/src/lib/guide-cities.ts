import type { ListedPlace } from "@/lib/all-places";
import { CITIES, cityRadiusKm, type City } from "@/lib/cities";
import { haversineKm } from "@/lib/utils";

// WHICH CITIES HAVE A GUIDE WORTH FINDING (MESITA-8167), from the one read of
// every place (lib/all-places.ts). Pure.

/** How many places a city needs before search engines are told about its page:
 *  under it the page works, says `noindex` and stays out of the sitemap. A
 *  judgement, not a measured number; this is the one place to change it. */
const PLACES_TO_LIST = 5;

export const isListedCity = (count: number): boolean => count >= PLACES_TO_LIST;

/** The city whose circle holds this point, the nearest centre first; null
 *  outside them all. */
export function cityAt(at: { lat: number; lng: number }): City | null {
  let found: City | null = null;
  let nearest = Infinity;
  for (const c of CITIES) {
    const km = haversineKm(c.lat, c.lng, at.lat, at.lng);
    if (km > cityRadiusKm(c) || km >= nearest) continue;
    found = c;
    nearest = km;
  }
  return found;
}

/** How many places sit inside each city's own circle; a city with none is
 *  absent. */
export function cityCounts(places: readonly ListedPlace[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { lat, lng } of places) {
    if (lat === null || lng === null) continue;
    for (const c of CITIES)
      if (haversineKm(c.lat, c.lng, lat, lng) <= cityRadiusKm(c))
        counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  }
  return counts;
}

/** The city menu's order: cities with places first, more places first, then
 *  the list's own order. */
export function citiesByPlaces(counts: ReadonlyMap<string, number>): string[] {
  const n = (id: string) => counts.get(id) ?? 0;
  return CITIES.map((c) => c.id).sort((a, b) => n(b) - n(a));
}
