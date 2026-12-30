// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations";
// "just mention the place and its a shortcut to teleport there"). Grouped by
// continent (MESITA-6562). THE SAME 24 AS THE PHONE (21 since Pato, 2026-12-16,
// MESITA-7137: "there are a ton of cities … fewer"; it had 56): change both
// this list and apps/mobile/shared/src/features/discovery/cities.ts. A fixed
// list of city centres: picking one flies the map there and the map loads
// that area as any move does. An id is also the city's address on the Guide
// (`/discover/<id>`, MESITA-8167), so renaming one breaks a public link. Mexico first (Pato, MESITA-7403). No counts: nothing here asks the backend.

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
// circle. 25 km covers most metros from their centre; a wider one names its
// own radius. The server takes 1 to 100 km (`readCityRadiusKm`).
const CITY_RADIUS_KM = 25;

/** A city's circle radius, km. */
export function cityRadiusKm(city: Pick<City, "radiusKm">): number {
  return city.radiusKm ?? CITY_RADIUS_KM;
}

/** The ring the Map's server draws is 0.9 of the distance to the nearest
 *  edge (`SCREEN_RING_INSET`): a box this much wider than the circle makes
 *  that ring the city's circle exactly. */
const RING_INSET = 0.9;

/** The box around a city's circle (MESITA-6912), as the Map's `bounds`:
 *  its nearest edge sits radius ÷ 0.9 from the centre, so the server's ring
 *  is the city's circle. */
export function cityCircleBox(city: Pick<City, "lat" | "lng" | "radiusKm">): {
  south: number;
  west: number;
  north: number;
  east: number;
} {
  const km = cityRadiusKm(city) / RING_INSET;
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.max(0.01, Math.cos((city.lat * Math.PI) / 180)));
  return { south: city.lat - dLat, west: city.lng - dLng, north: city.lat + dLat, east: city.lng + dLng };
}

export type Country = {
  /** ISO 3166-1 alpha-2, lower case. */
  id: string;
  /** i18n key of the country's name. */
  labelKey: string;
  /** The country's colour (MESITA-6562); since MESITA-6705 each city wears
   *  its country's flag instead, so the colour is the flag's fallback ring. */
  color: string;
  cities: City[];
};

type Continent = {
  id: "na" | "eu" | "as";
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
        id: "mx",
        labelKey: "guest.search.cities.mx",
        color: "#2e7d4f",
        cities: [
          { id: "cdmx", name: "Ciudad de México", lat: 19.4326, lng: -99.1332, radiusKm: 30 },
          { id: "monterrey", name: "Monterrey", lat: 25.6866, lng: -100.3161 },
          { id: "guadalajara", name: "Guadalajara", lat: 20.6597, lng: -103.3496 },
        ],
      },
      {
        id: "us",
        labelKey: "guest.search.cities.us",
        color: "#2f5fb3",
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
        labelKey: "guest.search.cities.ca",
        color: "#c0392b",
        cities: [
          { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832 },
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
        color: "#5b3fa0",
        cities: [
          { id: "london", name: "London", lat: 51.5072, lng: -0.1276 },
        ],
      },
      {
        id: "fr",
        labelKey: "guest.search.cities.fr",
        color: "#1f5fbf",
        cities: [
          { id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522 },
        ],
      },
      {
        id: "it",
        labelKey: "guest.search.cities.it",
        color: "#237a45",
        cities: [
          { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964 },
        ],
      },
      {
        id: "de",
        labelKey: "guest.search.cities.de",
        color: "#333333",
        cities: [
          { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405 },
        ],
      },
      {
        id: "es",
        labelKey: "guest.search.cities.es",
        color: "#c0392b",
        cities: [
          { id: "madrid", name: "Madrid", lat: 40.4168, lng: -3.7038 },
          { id: "barcelona", name: "Barcelona", lat: 41.3874, lng: 2.1686 },
        ],
      },
      {
        id: "nl",
        labelKey: "guest.search.cities.nl",
        color: "#d0611a",
        cities: [
          { id: "amsterdam", name: "Amsterdam", lat: 52.3676, lng: 4.9041 },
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
        color: "#c0392b",
        cities: [
          { id: "tokyo", name: "Tokyo", lat: 35.6762, lng: 139.6503 },
        ],
      },
      {
        id: "sg",
        labelKey: "guest.search.cities.sg",
        color: "#d0611a",
        cities: [
          { id: "singapore", name: "Singapore", lat: 1.3521, lng: 103.8198 },
        ],
      },
      {
        id: "id",
        labelKey: "guest.search.cities.id",
        color: "#c0392b",
        cities: [
          { id: "bali", name: "Bali", lat: -8.6705, lng: 115.2126, radiusKm: 40 },
        ],
      },
      {
        id: "ae",
        labelKey: "guest.search.cities.ae",
        color: "#5b3fa0",
        cities: [
          { id: "dubai", name: "Dubai", lat: 25.2048, lng: 55.2708 },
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

/** Every city, in the list's order. */
export const CITIES: readonly City[] = CONTINENTS.flatMap((continent) =>
  continent.countries.flatMap((country) => country.cities),
);

/** A country's flag emoji from its ISO 3166-1 alpha-2 id ("mx" -> 🇲🇽). */
export function flagEmoji(countryId: string): string {
  return String.fromCodePoint(...[...countryId.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
