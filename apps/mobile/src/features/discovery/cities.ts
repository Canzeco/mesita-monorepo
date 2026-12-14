// Copied from apps/web-landing/src/lib/cities.ts (MESITA-6569); keep the two in step.
// A change starts on the web and is copied here. Two changes from the web
// file: a country's colour lives in theme countryColors (the token lint), and
// the icons carry the phone's IconName (palm is palmtree, building is
// building-2).
import type { CountryId } from "@/theme";

import { HERE } from "./device";
import { DISTRITO_TEC, type ActiveLocation } from "./model";

// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations";
// "just mention the place and its a shortcut to teleport there"). Grouped by
// continent, one colour per country (MESITA-6562, Pato 2026-12-10: "group by
// continent. and different color per country"): North America (the United
// States blue, Canada red, Mexico green), Europe, Africa and Asia (no
// China: Mesita is blocked there). A fixed list of city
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

export type Country = {
  /** ISO 3166-1 alpha-2, lower case; its colour is theme countryColors[id]. */
  id: CountryId;
  /** i18n key of the country's name. */
  labelKey: string;
  cities: City[];
};

export type Continent = {
  id: "na" | "eu" | "af" | "as";
  /** i18n key of the continent's name. */
  labelKey: string;
  countries: Country[];
};

export const CONTINENTS: Continent[] = [
  {
    id: "na",
    labelKey: "guest.search.cities.na",
    countries: [
      {
        id: "us",
        labelKey: "guest.search.cities.us",
        cities: [
          { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006, icon: "building-2" },
          { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, icon: "palmtree", radiusKm: 40 },
          { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298, icon: "building-2" },
          { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, icon: "sun", radiusKm: 35 },
          { id: "dallas", name: "Dallas", lat: 32.7767, lng: -96.797, icon: "landmark" },
          { id: "san-francisco", name: "San Francisco", lat: 37.7749, lng: -122.4194, icon: "waves" },
          { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918, icon: "palmtree" },
          { id: "atlanta", name: "Atlanta", lat: 33.749, lng: -84.388, icon: "landmark" },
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
      {
        id: "mx",
        labelKey: "guest.search.cities.mx",
        cities: [
          { id: "cdmx", name: "Ciudad de México", lat: 19.4326, lng: -99.1332, icon: "landmark", radiusKm: 30 },
          { id: "monterrey", name: "Monterrey", lat: 25.6866, lng: -100.3161, icon: "mountain" },
          { id: "guadalajara", name: "Guadalajara", lat: 20.6597, lng: -103.3496, icon: "church" },
        ],
      },
    ],
  },
  {
    id: "eu",
    labelKey: "guest.search.cities.eu",
    countries: [
      {
        id: "gb",
        labelKey: "guest.search.cities.gb",
        cities: [
          { id: "london", name: "London", lat: 51.5072, lng: -0.1276, icon: "castle" },
          { id: "manchester", name: "Manchester", lat: 53.4808, lng: -2.2426, icon: "building-2" },
        ],
      },
      {
        id: "fr",
        labelKey: "guest.search.cities.fr",
        cities: [
          { id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522, icon: "landmark" },
          { id: "lyon", name: "Lyon", lat: 45.764, lng: 4.8357, icon: "church" },
        ],
      },
      {
        id: "it",
        labelKey: "guest.search.cities.it",
        cities: [
          { id: "milan", name: "Milan", lat: 45.4642, lng: 9.19, icon: "church" },
          { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964, icon: "landmark" },
        ],
      },
      {
        id: "de",
        labelKey: "guest.search.cities.de",
        cities: [
          { id: "munich", name: "Munich", lat: 48.1351, lng: 11.582, icon: "mountain" },
          { id: "frankfurt", name: "Frankfurt", lat: 50.1109, lng: 8.6821, icon: "building-2" },
          { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405, icon: "landmark" },
          { id: "hamburg", name: "Hamburg", lat: 53.5511, lng: 9.9937, icon: "waves" },
          { id: "stuttgart", name: "Stuttgart", lat: 48.7758, lng: 9.1829, icon: "castle" },
        ],
      },
      {
        id: "es",
        labelKey: "guest.search.cities.es",
        cities: [
          { id: "madrid", name: "Madrid", lat: 40.4168, lng: -3.7038, icon: "landmark" },
          { id: "barcelona", name: "Barcelona", lat: 41.3874, lng: 2.1686, icon: "church" },
        ],
      },
      {
        id: "nl",
        labelKey: "guest.search.cities.nl",
        cities: [
          { id: "amsterdam", name: "Amsterdam", lat: 52.3676, lng: 4.9041, icon: "waves" },
          { id: "rotterdam", name: "Rotterdam", lat: 51.9244, lng: 4.4777, icon: "building-2" },
        ],
      },
      {
        id: "ch",
        labelKey: "guest.search.cities.ch",
        cities: [
          { id: "zurich", name: "Zurich", lat: 47.3769, lng: 8.5417, icon: "mountain" },
        ],
      },
      {
        id: "ie",
        labelKey: "guest.search.cities.ie",
        cities: [
          { id: "dublin", name: "Dublin", lat: 53.3498, lng: -6.2603, icon: "castle" },
        ],
      },
      {
        id: "tr",
        labelKey: "guest.search.cities.tr",
        cities: [
          { id: "istanbul", name: "Istanbul", lat: 41.0082, lng: 28.9784, icon: "church" },
        ],
      },
      {
        id: "pl",
        labelKey: "guest.search.cities.pl",
        cities: [
          { id: "warsaw", name: "Warsaw", lat: 52.2297, lng: 21.0122, icon: "castle" },
        ],
      },
      {
        id: "pt",
        labelKey: "guest.search.cities.pt",
        cities: [
          { id: "lisbon", name: "Lisbon", lat: 38.7223, lng: -9.1393, icon: "sun" },
        ],
      },
    ],
  },
  {
    id: "af",
    labelKey: "guest.search.cities.af",
    countries: [
      {
        id: "ng",
        labelKey: "guest.search.cities.ng",
        cities: [
          { id: "lagos", name: "Lagos", lat: 6.5244, lng: 3.3792, icon: "waves" },
        ],
      },
      {
        id: "za",
        labelKey: "guest.search.cities.za",
        cities: [
          { id: "johannesburg", name: "Johannesburg", lat: -26.2041, lng: 28.0473, icon: "building-2" },
        ],
      },
      {
        id: "eg",
        labelKey: "guest.search.cities.eg",
        cities: [
          { id: "cairo", name: "Cairo", lat: 30.0444, lng: 31.2357, icon: "sun" },
        ],
      },
      {
        id: "ke",
        labelKey: "guest.search.cities.ke",
        cities: [
          { id: "nairobi", name: "Nairobi", lat: -1.2921, lng: 36.8219, icon: "palmtree" },
        ],
      },
      {
        id: "ma",
        labelKey: "guest.search.cities.ma",
        cities: [
          { id: "casablanca", name: "Casablanca", lat: 33.5731, lng: -7.5898, icon: "church" },
        ],
      },
    ],
  },
  {
    id: "as",
    labelKey: "guest.search.cities.as",
    countries: [
      {
        id: "jp",
        labelKey: "guest.search.cities.jp",
        cities: [
          { id: "tokyo", name: "Tokyo", lat: 35.6762, lng: 139.6503, icon: "building-2" },
        ],
      },
      {
        id: "sg",
        labelKey: "guest.search.cities.sg",
        cities: [
          { id: "singapore", name: "Singapore", lat: 1.3521, lng: 103.8198, icon: "palmtree" },
        ],
      },
      {
        id: "in",
        labelKey: "guest.search.cities.in",
        cities: [
          { id: "mumbai", name: "Mumbai", lat: 19.076, lng: 72.8777, icon: "waves" },
        ],
      },
      {
        id: "kr",
        labelKey: "guest.search.cities.kr",
        cities: [
          { id: "seoul", name: "Seoul", lat: 37.5665, lng: 126.978, icon: "mountain" },
        ],
      },
      {
        id: "ae",
        labelKey: "guest.search.cities.ae",
        cities: [
          { id: "dubai", name: "Dubai", lat: 25.2048, lng: 55.2708, icon: "sun" },
        ],
      },
    ],
  },
];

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
 *  Location window offers Current location, the guest's saved addresses
 *  (MESITA-6914) and the cities, so a stored choice is read as one of them.
 *  - Current location, a city or a saved address (MESITA-6914): kept.
 *  - Distrito Tec (the default): its point is kept and it reads "Monterrey",
 *    the web's LocationPicker rule, so ranking does not move.
 *  - Anything else (a saved pin, an old autocomplete pick): Monterrey at once,
 *    and `upgrade` asks the caller to try Current location when Location is
 *    already allowed (never asked on launch).
 *  `changed` is true when the stored value must be rewritten. Pure. */
export function migrateStoredChoice(next: ActiveLocation): { now: ActiveLocation; changed: boolean; upgrade: boolean } {
  if (next.name === HERE || next.savedId || cityOf(next)) return { now: next, changed: false, upgrade: false };
  if (next.name === DISTRITO_TEC.name) return { now: { ...next, name: MONTERREY.name }, changed: true, upgrade: false };
  return { now: MONTERREY_CHOICE, changed: true, upgrade: true };
}
