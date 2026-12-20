// THE 24 CITIES, the phone's and mesita.ai's (21 since Pato, 2026-12-16, MESITA-7137:
// "there are a ton of cities … fewer"; the phone had 31 and the web 56).
// Austin, Seattle and Boston joined on 2026-12-19 (Pato, MESITA-7467: "Add all
// three"). apps/web-landing/src/lib/cities.ts holds the same list: change both.

import { HERE } from "./device";
import { DISTRITO_TEC, type ActiveLocation } from "./model";

// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations").
// A fixed list of city centres: picking one flies the map there and the map
// loads that area as any move does. No counts: nothing here asks the backend.
// Each city wears its country's flag (components/flag.tsx); no country or
// continent is named.

export type City = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** The circle that covers the city, km from its centre (MESITA-6912);
   *  absent = CITY_RADIUS_KM. Set only for a metro wider than that. */
  radiusKm?: number;
};

// A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): it is its centre
// and a circle that covers it, ranked with the Map and City lanes over that
// circle on Home and Search. The web's lib/cities.ts holds the same numbers.
const CITY_RADIUS_KM = 25;

/** A city's circle radius, km. */
export function cityRadiusKm(city: Pick<City, "radiusKm">): number {
  return city.radiusKm ?? CITY_RADIUS_KM;
}

/** The Map's server draws its ring at 0.9 of the distance to the nearest
 *  edge (`SCREEN_RING_INSET`). */
const RING_INSET = 0.9;

/** The box around a city's circle, as the Map's `bounds`: its nearest edge
 *  sits radius ÷ 0.9 from the centre, so the server's ring is the circle. */
export function cityCircleBox(city: Pick<City, "lat" | "lng" | "radiusKm">): {
  north: number;
  south: number;
  east: number;
  west: number;
} {
  const km = cityRadiusKm(city) / RING_INSET;
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.max(0.01, Math.cos((city.lat * Math.PI) / 180)));
  return { north: city.lat + dLat, south: city.lat - dLat, east: city.lng + dLng, west: city.lng - dLng };
}

/** The cities' countries, ISO 3166-1 alpha-2, lower case. */
export type CountryId = "mx" | "us" | "ca" | "gb" | "fr" | "es" | "it" | "de" | "nl" | "jp" | "sg" | "id" | "ae";

/** A country's flag is FLAG_SVG[id] (flag-svgs.ts). */
export type Country = { id: CountryId; cities: City[] };

// In the order the Location page draws them: Mexico, the United States,
// Canada, Europe, Asia.
export const COUNTRIES: Country[] = [
  {
    id: "mx",
    cities: [
      { id: "cdmx", name: "Mexico City", lat: 19.4326, lng: -99.1332, radiusKm: 30 },
      { id: "monterrey", name: "Monterrey", lat: 25.6866, lng: -100.3161 },
      { id: "guadalajara", name: "Guadalajara", lat: 20.6597, lng: -103.3496 },
    ],
  },
  {
    id: "us",
    cities: [
      { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006 },
      { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, radiusKm: 40 },
      { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298 },
      { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, radiusKm: 35 },
      { id: "san-francisco", name: "San Francisco", lat: 37.7749, lng: -122.4194 },
      { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918 },
      { id: "austin", name: "Austin", lat: 30.2672, lng: -97.7431 },
      { id: "seattle", name: "Seattle", lat: 47.6062, lng: -122.3321 },
      { id: "boston", name: "Boston", lat: 42.3601, lng: -71.0589 },
    ],
  },
  {
    id: "ca",
    cities: [
      { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832 },
    ],
  },
  {
    id: "gb",
    cities: [
      { id: "london", name: "London", lat: 51.5072, lng: -0.1276 },
    ],
  },
  {
    id: "fr",
    cities: [
      { id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522 },
    ],
  },
  {
    id: "es",
    cities: [
      { id: "madrid", name: "Madrid", lat: 40.4168, lng: -3.7038 },
      { id: "barcelona", name: "Barcelona", lat: 41.3874, lng: 2.1686 },
    ],
  },
  {
    id: "it",
    cities: [
      { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964 },
    ],
  },
  {
    id: "de",
    cities: [
      { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405 },
    ],
  },
  {
    id: "nl",
    cities: [
      { id: "amsterdam", name: "Amsterdam", lat: 52.3676, lng: 4.9041 },
    ],
  },
  {
    id: "jp",
    cities: [
      { id: "tokyo", name: "Tokyo", lat: 35.6762, lng: 139.6503 },
    ],
  },
  {
    id: "sg",
    cities: [
      { id: "singapore", name: "Singapore", lat: 1.3521, lng: 103.8198 },
    ],
  },
  {
    id: "id",
    cities: [
      { id: "bali", name: "Bali", lat: -8.6705, lng: 115.2126, radiusKm: 40 },
    ],
  },
  {
    id: "ae",
    cities: [
      { id: "dubai", name: "Dubai", lat: 25.2048, lng: 55.2708 },
    ],
  },
];

/** A city's old name, as a stored choice may still carry it (MESITA-6940:
 *  "Ciudad de México" is now "Mexico City"). */
const RENAMED: Record<string, string> = { "Ciudad de México": "Mexico City" };

/** A city by its id; null for an unknown id. */
function cityById(id: string): City | null {
  return COUNTRIES.flatMap((k) => k.cities).find((c) => c.id === id) ?? null;
}

/** The city a stored choice names, or null. City names are unique and never
 *  translated, so the stored name is the match. */
export function cityOf(loc: { name: string } | null | undefined): City | null {
  return loc ? (COUNTRIES.flatMap((k) => k.cities).find((c) => c.name === loc.name) ?? null) : null;
}

/** The country whose flag a stored choice wears; null when it is no city. */
export function countryOfCity(loc: { name: string } | null | undefined): CountryId | null {
  return loc ? (COUNTRIES.find((k) => k.cities.some((c) => c.name === loc.name))?.id ?? null) : null;
}

export const MONTERREY: City = cityById("monterrey")!;

/** Monterrey's centre as a stored choice. */
const MONTERREY_CHOICE: ActiveLocation = { lat: MONTERREY.lat, lng: MONTERREY.lng, name: MONTERREY.name };

/** THE STORED CHOICE ON LAUNCH (MESITA-6569, decided with the issue): the
 *  Location page offers Current location, the guest's saved addresses
 *  (MESITA-6914) and the cities, so a stored choice is read as one of them.
 *  - Current location, a city or a saved address (MESITA-6914): kept.
 *  - A renamed city (MESITA-6940): its new name, the same point.
 *  - Distrito Tec (the default): its point is kept and it reads "Monterrey",
 *    the web's LocationPicker rule, so ranking does not move.
 *  - Anything else (a saved pin, an old autocomplete pick): Monterrey at once,
 *    and `upgrade` asks the caller to try Current location when Location is
 *    already allowed (never asked on launch).
 *  `changed` is true when the stored value must be rewritten. Pure. */
export function migrateStoredChoice(next: ActiveLocation): { now: ActiveLocation; changed: boolean; upgrade: boolean } {
  const renamed = RENAMED[next.name];
  if (renamed) return { now: { ...next, name: renamed }, changed: true, upgrade: false };
  if (next.name === HERE || next.savedId || cityOf(next)) return { now: next, changed: false, upgrade: false };
  if (next.name === DISTRITO_TEC.name) return { now: { ...next, name: MONTERREY.name }, changed: true, upgrade: false };
  return { now: MONTERREY_CHOICE, changed: true, upgrade: true };
}
