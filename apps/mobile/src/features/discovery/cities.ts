// First copied from apps/web-landing/src/lib/cities.ts (MESITA-6569). Since
// MESITA-6940 the phone keeps its own shorter list (Pato, 2026-12-14: "Only
// top 20 cities. only north america or europe for the moment", then Asia and
// ten for the United States): 31 cities, no Africa, no South America. The
// guest web keeps its own list. The icons carry the phone's IconName.

import { HERE } from "./device";
import { DISTRITO_TEC, type ActiveLocation } from "./model";

// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations";
// "just mention the place and its a shortcut to teleport there"). Grouped by
// continent (MESITA-6562): North America, Europe and Asia (no China: Mesita
// is blocked there); the Location page heads each country with its flag
// (MESITA-6959). A fixed list of city
// centres: picking one flies the map there and the map loads that area as
// any move does. No counts: nothing here asks the backend.

export type CityIcon =
  | "mountain"
  | "landmark"
  | "church"
  | "waves"
  | "palmtree"
  | "building-2"
  | "castle"
  | "sun";

export type City = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  icon: CityIcon;
  /** The circle that covers the city, km from its centre (MESITA-6912);
   *  absent = CITY_RADIUS_KM. Set only for a metro wider than that. */
  radiusKm?: number;
};

// A CITY IS NOT A POINT (Pato, 2026-12-14, MESITA-6912): it is its centre
// and a circle that covers it, ranked with the Map and City lanes over that
// circle on Home and Search. The web's lib/cities.ts holds the same numbers.
export const CITY_RADIUS_KM = 25;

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

/** The phone's countries, ISO 3166-1 alpha-2, lower case. */
export type CountryId = "mx" | "us" | "ca" | "gb" | "fr" | "es" | "it" | "de" | "nl" | "pt" | "jp" | "kr" | "sg" | "id" | "ae";

export type Country = {
  /** ISO 3166-1 alpha-2, lower case: its flag is flagOf(id). */
  id: CountryId;
  /** i18n key of the country's name. */
  labelKey: string;
  cities: City[];
};

export type Continent = {
  id: "na" | "eu" | "as";
  /** i18n key of the continent's name. */
  labelKey: string;
  countries: Country[];
};

// THE PHONE'S CITIES (MESITA-6940), in the order the Location page draws
// them: Mexico, the United States, Canada, Europe, Asia, each by size.
export const CONTINENTS: Continent[] = [
  {
    id: "na",
    labelKey: "guest.search.cities.na",
    countries: [
      {
        id: "mx",
        labelKey: "guest.search.cities.mx",
        cities: [
          { id: "cdmx", name: "Mexico City", lat: 19.4326, lng: -99.1332, icon: "landmark", radiusKm: 30 },
          { id: "monterrey", name: "Monterrey", lat: 25.6866, lng: -100.3161, icon: "mountain" },
          { id: "guadalajara", name: "Guadalajara", lat: 20.6597, lng: -103.3496, icon: "church" },
        ],
      },
      {
        id: "us",
        labelKey: "guest.search.cities.us",
        cities: [
          { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006, icon: "building-2" },
          { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, icon: "palmtree", radiusKm: 40 },
          { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298, icon: "building-2" },
          { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, icon: "sun", radiusKm: 35 },
          { id: "dallas", name: "Dallas", lat: 32.7767, lng: -96.797, icon: "landmark" },
          { id: "austin", name: "Austin", lat: 30.2672, lng: -97.7431, icon: "sun" },
          { id: "san-francisco", name: "San Francisco", lat: 37.7749, lng: -122.4194, icon: "waves" },
          { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918, icon: "palmtree" },
          { id: "boston", name: "Boston", lat: 42.3601, lng: -71.0589, icon: "church" },
          { id: "seattle", name: "Seattle", lat: 47.6062, lng: -122.3321, icon: "mountain" },
        ],
      },
      {
        id: "ca",
        labelKey: "guest.search.cities.ca",
        cities: [
          { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832, icon: "building-2" },
          { id: "montreal", name: "Montréal", lat: 45.5019, lng: -73.5674, icon: "church" },
          { id: "vancouver", name: "Vancouver", lat: 49.2827, lng: -123.1207, icon: "mountain" },
        ],
      },
    ],
  },
  {
    id: "eu",
    labelKey: "guest.search.cities.eu",
    countries: [
      { id: "gb", labelKey: "guest.search.cities.gb", cities: [{ id: "london", name: "London", lat: 51.5072, lng: -0.1276, icon: "castle" }] },
      { id: "fr", labelKey: "guest.search.cities.fr", cities: [{ id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522, icon: "landmark" }] },
      {
        id: "es",
        labelKey: "guest.search.cities.es",
        cities: [
          { id: "madrid", name: "Madrid", lat: 40.4168, lng: -3.7038, icon: "landmark" },
          { id: "barcelona", name: "Barcelona", lat: 41.3874, lng: 2.1686, icon: "church" },
        ],
      },
      {
        id: "it",
        labelKey: "guest.search.cities.it",
        cities: [
          { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964, icon: "landmark" },
          { id: "milan", name: "Milan", lat: 45.4642, lng: 9.19, icon: "church" },
        ],
      },
      {
        id: "de",
        labelKey: "guest.search.cities.de",
        cities: [
          { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405, icon: "landmark" },
          { id: "munich", name: "Munich", lat: 48.1351, lng: 11.582, icon: "mountain" },
        ],
      },
      { id: "nl", labelKey: "guest.search.cities.nl", cities: [{ id: "amsterdam", name: "Amsterdam", lat: 52.3676, lng: 4.9041, icon: "waves" }] },
      { id: "pt", labelKey: "guest.search.cities.pt", cities: [{ id: "lisbon", name: "Lisbon", lat: 38.7223, lng: -9.1393, icon: "sun" }] },
    ],
  },
  {
    id: "as",
    labelKey: "guest.search.cities.as",
    countries: [
      { id: "jp", labelKey: "guest.search.cities.jp", cities: [{ id: "tokyo", name: "Tokyo", lat: 35.6762, lng: 139.6503, icon: "building-2" }] },
      { id: "kr", labelKey: "guest.search.cities.kr", cities: [{ id: "seoul", name: "Seoul", lat: 37.5665, lng: 126.978, icon: "mountain" }] },
      { id: "sg", labelKey: "guest.search.cities.sg", cities: [{ id: "singapore", name: "Singapore", lat: 1.3521, lng: 103.8198, icon: "palmtree" }] },
      // Bali is an island, not a city (decision: centred on Denpasar, a 30 km
      // circle that covers Canggu, Seminyak and Ubud).
      { id: "id", labelKey: "guest.search.cities.id", cities: [{ id: "bali", name: "Bali", lat: -8.65, lng: 115.2167, icon: "palmtree", radiusKm: 30 }] },
      { id: "ae", labelKey: "guest.search.cities.ae", cities: [{ id: "dubai", name: "Dubai", lat: 25.2048, lng: 55.2708, icon: "sun" }] },
    ],
  },
];

/** A country's flag emoji, from its two letters' regional indicators. */
export function flagOf(id: CountryId): string {
  return String.fromCodePoint(...[...id.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Every city in drawing order, with the country it belongs to. */
export const ALL_CITIES: { city: City; country: Country }[] = CONTINENTS.flatMap((k) =>
  k.countries.flatMap((country) => country.cities.map((city) => ({ city, country }))),
);

/** A city's old name, as a stored choice may still carry it (MESITA-6940:
 *  "Ciudad de México" is now "Mexico City"). */
const RENAMED: Record<string, string> = { "Ciudad de México": "Mexico City" };

/** A city by its id, from any continent; null for an unknown id. */
export function cityById(id: string): City | null {
  for (const continent of CONTINENTS) {
    for (const country of continent.countries) {
      const city = country.cities.find((c) => c.id === id);
      if (city) return city;
    }
  }
  return null;
}

/** The city a stored choice names, or null. City names are unique and never
 *  translated, so the stored name is the match. */
export function cityOf(loc: { name: string } | null | undefined): City | null {
  if (!loc) return null;
  for (const continent of CONTINENTS) {
    for (const country of continent.countries) {
      const city = country.cities.find((c) => c.name === loc.name);
      if (city) return city;
    }
  }
  return null;
}

export const MONTERREY: City = cityById("monterrey")!;

/** Monterrey's centre as a stored choice. */
export const MONTERREY_CHOICE: ActiveLocation = { lat: MONTERREY.lat, lng: MONTERREY.lng, name: MONTERREY.name };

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
