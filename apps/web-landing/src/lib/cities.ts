// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations";
// "just mention the place and its a shortcut to teleport there"). Grouped by
// continent, one colour per country (MESITA-6562, Pato 2026-12-10: "group by
// continent. and different color per country"): North America (the United
// States blue, Canada red, Mexico green), South America (MESITA-6705, its
// ten largest cities), Europe, Africa and Asia (no
// China: Mesita is blocked there). A fixed list of city
// centres: picking one flies the map there and the map loads that area as
// any move does. No counts: nothing here asks the backend.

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
export const CITY_RADIUS_KM = 25;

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

export type Continent = {
  id: "na" | "sa" | "eu" | "af" | "as";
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
        color: "#2f5fb3",
        cities: [
          { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006 },
          { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, radiusKm: 40 },
          { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298 },
          { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, radiusKm: 35 },
          { id: "dallas", name: "Dallas", lat: 32.7767, lng: -96.797 },
          { id: "san-francisco", name: "San Francisco", lat: 37.7749, lng: -122.4194 },
          { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918 },
          { id: "atlanta", name: "Atlanta", lat: 33.749, lng: -84.388 },
          { id: "boston", name: "Boston", lat: 42.3601, lng: -71.0589 },
          { id: "seattle", name: "Seattle", lat: 47.6062, lng: -122.3321 },
        ],
      },
      {
        id: "ca",
        labelKey: "guest.search.cities.ca",
        color: "#c0392b",
        cities: [
          { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832 },
          { id: "montreal", name: "Montréal", lat: 45.5019, lng: -73.5674 },
          { id: "vancouver", name: "Vancouver", lat: 49.2827, lng: -123.1207 },
        ],
      },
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
    ],
  },
  {
    id: "sa",
    labelKey: "guest.search.cities.sa",
    countries: [
      {
        id: "br",
        labelKey: "guest.search.cities.br",
        color: "#2e7d4f",
        cities: [
          { id: "sao-paulo", name: "São Paulo", lat: -23.5505, lng: -46.6333 },
          { id: "rio-de-janeiro", name: "Rio de Janeiro", lat: -22.9068, lng: -43.1729 },
          { id: "belo-horizonte", name: "Belo Horizonte", lat: -19.9167, lng: -43.9345 },
          { id: "brasilia", name: "Brasília", lat: -15.7975, lng: -47.8919 },
        ],
      },
      {
        id: "ar",
        labelKey: "guest.search.cities.ar",
        color: "#3a86c8",
        cities: [
          { id: "buenos-aires", name: "Buenos Aires", lat: -34.6037, lng: -58.3816 },
        ],
      },
      {
        id: "pe",
        labelKey: "guest.search.cities.pe",
        color: "#c0392b",
        cities: [
          { id: "lima", name: "Lima", lat: -12.0464, lng: -77.0428 },
        ],
      },
      {
        id: "co",
        labelKey: "guest.search.cities.co",
        color: "#b8860b",
        cities: [
          { id: "bogota", name: "Bogotá", lat: 4.711, lng: -74.0721 },
          { id: "medellin", name: "Medellín", lat: 6.2442, lng: -75.5812 },
        ],
      },
      {
        id: "cl",
        labelKey: "guest.search.cities.cl",
        color: "#1f5fbf",
        cities: [
          { id: "santiago", name: "Santiago", lat: -33.4489, lng: -70.6693 },
        ],
      },
      {
        id: "uy",
        labelKey: "guest.search.cities.uy",
        color: "#5b3fa0",
        cities: [
          { id: "montevideo", name: "Montevideo", lat: -34.9011, lng: -56.1645 },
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
          { id: "manchester", name: "Manchester", lat: 53.4808, lng: -2.2426 },
        ],
      },
      {
        id: "fr",
        labelKey: "guest.search.cities.fr",
        color: "#1f5fbf",
        cities: [
          { id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522 },
          { id: "lyon", name: "Lyon", lat: 45.764, lng: 4.8357 },
        ],
      },
      {
        id: "it",
        labelKey: "guest.search.cities.it",
        color: "#237a45",
        cities: [
          { id: "milan", name: "Milan", lat: 45.4642, lng: 9.19 },
          { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964 },
        ],
      },
      {
        id: "de",
        labelKey: "guest.search.cities.de",
        color: "#333333",
        cities: [
          { id: "munich", name: "Munich", lat: 48.1351, lng: 11.582 },
          { id: "frankfurt", name: "Frankfurt", lat: 50.1109, lng: 8.6821 },
          { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405 },
          { id: "hamburg", name: "Hamburg", lat: 53.5511, lng: 9.9937 },
          { id: "stuttgart", name: "Stuttgart", lat: 48.7758, lng: 9.1829 },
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
          { id: "rotterdam", name: "Rotterdam", lat: 51.9244, lng: 4.4777 },
        ],
      },
      {
        id: "ch",
        labelKey: "guest.search.cities.ch",
        color: "#0f7c8c",
        cities: [
          { id: "zurich", name: "Zurich", lat: 47.3769, lng: 8.5417 },
        ],
      },
      {
        id: "ie",
        labelKey: "guest.search.cities.ie",
        color: "#5f8a1f",
        cities: [
          { id: "dublin", name: "Dublin", lat: 53.3498, lng: -6.2603 },
        ],
      },
      {
        id: "tr",
        labelKey: "guest.search.cities.tr",
        color: "#b3266b",
        cities: [
          { id: "istanbul", name: "Istanbul", lat: 41.0082, lng: 28.9784 },
        ],
      },
      {
        id: "pl",
        labelKey: "guest.search.cities.pl",
        color: "#7a4b2a",
        cities: [
          { id: "warsaw", name: "Warsaw", lat: 52.2297, lng: 21.0122 },
        ],
      },
      {
        id: "pt",
        labelKey: "guest.search.cities.pt",
        color: "#8a6d0f",
        cities: [
          { id: "lisbon", name: "Lisbon", lat: 38.7223, lng: -9.1393 },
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
        color: "#237a45",
        cities: [
          { id: "lagos", name: "Lagos", lat: 6.5244, lng: 3.3792 },
        ],
      },
      {
        id: "za",
        labelKey: "guest.search.cities.za",
        color: "#1f5fbf",
        cities: [
          { id: "johannesburg", name: "Johannesburg", lat: -26.2041, lng: 28.0473 },
        ],
      },
      {
        id: "eg",
        labelKey: "guest.search.cities.eg",
        color: "#8a6d0f",
        cities: [
          { id: "cairo", name: "Cairo", lat: 30.0444, lng: 31.2357 },
        ],
      },
      {
        id: "ke",
        labelKey: "guest.search.cities.ke",
        color: "#333333",
        cities: [
          { id: "nairobi", name: "Nairobi", lat: -1.2921, lng: 36.8219 },
        ],
      },
      {
        id: "ma",
        labelKey: "guest.search.cities.ma",
        color: "#b3266b",
        cities: [
          { id: "casablanca", name: "Casablanca", lat: 33.5731, lng: -7.5898 },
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
        id: "in",
        labelKey: "guest.search.cities.in",
        color: "#237a45",
        cities: [
          { id: "mumbai", name: "Mumbai", lat: 19.076, lng: 72.8777 },
        ],
      },
      {
        id: "kr",
        labelKey: "guest.search.cities.kr",
        color: "#1f5fbf",
        cities: [
          { id: "seoul", name: "Seoul", lat: 37.5665, lng: 126.978 },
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

/** A country's flag emoji from its ISO 3166-1 alpha-2 id ("mx" -> 🇲🇽). */
export function flagEmoji(countryId: string): string {
  return String.fromCodePoint(...[...countryId.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
