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
  | "palm"
  | "building"
  | "castle"
  | "sun";

export type City = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  icon: CityIcon;
};

export type Country = {
  /** ISO 3166-1 alpha-2, lower case. */
  id: string;
  /** i18n key of the country's name. */
  labelKey: string;
  /** The circle behind every city's mark; dark enough for a white mark. */
  color: string;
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
        color: "#2f5fb3",
        cities: [
          { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006, icon: "building" },
          { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, icon: "palm" },
          { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298, icon: "building" },
          { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, icon: "sun" },
          { id: "dallas", name: "Dallas", lat: 32.7767, lng: -96.797, icon: "landmark" },
          { id: "san-francisco", name: "San Francisco", lat: 37.7749, lng: -122.4194, icon: "waves" },
          { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918, icon: "palm" },
          { id: "atlanta", name: "Atlanta", lat: 33.749, lng: -84.388, icon: "landmark" },
          { id: "boston", name: "Boston", lat: 42.3601, lng: -71.0589, icon: "church" },
          { id: "seattle", name: "Seattle", lat: 47.6062, lng: -122.3321, icon: "mountain" },
        ],
      },
      {
        id: "ca",
        labelKey: "guest.search.cities.ca",
        color: "#c0392b",
        cities: [
          { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832, icon: "building" },
          { id: "montreal", name: "Montréal", lat: 45.5019, lng: -73.5674, icon: "church" },
          { id: "vancouver", name: "Vancouver", lat: 49.2827, lng: -123.1207, icon: "mountain" },
        ],
      },
      {
        id: "mx",
        labelKey: "guest.search.cities.mx",
        color: "#2e7d4f",
        cities: [
          { id: "cdmx", name: "Ciudad de México", lat: 19.4326, lng: -99.1332, icon: "landmark" },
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
        color: "#5b3fa0",
        cities: [
          { id: "london", name: "London", lat: 51.5072, lng: -0.1276, icon: "castle" },
          { id: "manchester", name: "Manchester", lat: 53.4808, lng: -2.2426, icon: "building" },
        ],
      },
      {
        id: "fr",
        labelKey: "guest.search.cities.fr",
        color: "#1f5fbf",
        cities: [
          { id: "paris", name: "Paris", lat: 48.8566, lng: 2.3522, icon: "landmark" },
          { id: "lyon", name: "Lyon", lat: 45.764, lng: 4.8357, icon: "church" },
        ],
      },
      {
        id: "it",
        labelKey: "guest.search.cities.it",
        color: "#237a45",
        cities: [
          { id: "milan", name: "Milan", lat: 45.4642, lng: 9.19, icon: "church" },
          { id: "rome", name: "Rome", lat: 41.9028, lng: 12.4964, icon: "landmark" },
        ],
      },
      {
        id: "de",
        labelKey: "guest.search.cities.de",
        color: "#333333",
        cities: [
          { id: "munich", name: "Munich", lat: 48.1351, lng: 11.582, icon: "mountain" },
          { id: "frankfurt", name: "Frankfurt", lat: 50.1109, lng: 8.6821, icon: "building" },
          { id: "berlin", name: "Berlin", lat: 52.52, lng: 13.405, icon: "landmark" },
          { id: "hamburg", name: "Hamburg", lat: 53.5511, lng: 9.9937, icon: "waves" },
          { id: "stuttgart", name: "Stuttgart", lat: 48.7758, lng: 9.1829, icon: "castle" },
        ],
      },
      {
        id: "es",
        labelKey: "guest.search.cities.es",
        color: "#c0392b",
        cities: [
          { id: "madrid", name: "Madrid", lat: 40.4168, lng: -3.7038, icon: "landmark" },
          { id: "barcelona", name: "Barcelona", lat: 41.3874, lng: 2.1686, icon: "church" },
        ],
      },
      {
        id: "nl",
        labelKey: "guest.search.cities.nl",
        color: "#d0611a",
        cities: [
          { id: "amsterdam", name: "Amsterdam", lat: 52.3676, lng: 4.9041, icon: "waves" },
          { id: "rotterdam", name: "Rotterdam", lat: 51.9244, lng: 4.4777, icon: "building" },
        ],
      },
      {
        id: "ch",
        labelKey: "guest.search.cities.ch",
        color: "#0f7c8c",
        cities: [
          { id: "zurich", name: "Zurich", lat: 47.3769, lng: 8.5417, icon: "mountain" },
        ],
      },
      {
        id: "ie",
        labelKey: "guest.search.cities.ie",
        color: "#5f8a1f",
        cities: [
          { id: "dublin", name: "Dublin", lat: 53.3498, lng: -6.2603, icon: "castle" },
        ],
      },
      {
        id: "tr",
        labelKey: "guest.search.cities.tr",
        color: "#b3266b",
        cities: [
          { id: "istanbul", name: "Istanbul", lat: 41.0082, lng: 28.9784, icon: "church" },
        ],
      },
      {
        id: "pl",
        labelKey: "guest.search.cities.pl",
        color: "#7a4b2a",
        cities: [
          { id: "warsaw", name: "Warsaw", lat: 52.2297, lng: 21.0122, icon: "castle" },
        ],
      },
      {
        id: "pt",
        labelKey: "guest.search.cities.pt",
        color: "#8a6d0f",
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
        color: "#237a45",
        cities: [
          { id: "lagos", name: "Lagos", lat: 6.5244, lng: 3.3792, icon: "waves" },
        ],
      },
      {
        id: "za",
        labelKey: "guest.search.cities.za",
        color: "#1f5fbf",
        cities: [
          { id: "johannesburg", name: "Johannesburg", lat: -26.2041, lng: 28.0473, icon: "building" },
        ],
      },
      {
        id: "eg",
        labelKey: "guest.search.cities.eg",
        color: "#8a6d0f",
        cities: [
          { id: "cairo", name: "Cairo", lat: 30.0444, lng: 31.2357, icon: "sun" },
        ],
      },
      {
        id: "ke",
        labelKey: "guest.search.cities.ke",
        color: "#333333",
        cities: [
          { id: "nairobi", name: "Nairobi", lat: -1.2921, lng: 36.8219, icon: "palm" },
        ],
      },
      {
        id: "ma",
        labelKey: "guest.search.cities.ma",
        color: "#b3266b",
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
        color: "#c0392b",
        cities: [
          { id: "tokyo", name: "Tokyo", lat: 35.6762, lng: 139.6503, icon: "building" },
        ],
      },
      {
        id: "sg",
        labelKey: "guest.search.cities.sg",
        color: "#d0611a",
        cities: [
          { id: "singapore", name: "Singapore", lat: 1.3521, lng: 103.8198, icon: "palm" },
        ],
      },
      {
        id: "in",
        labelKey: "guest.search.cities.in",
        color: "#237a45",
        cities: [
          { id: "mumbai", name: "Mumbai", lat: 19.076, lng: 72.8777, icon: "waves" },
        ],
      },
      {
        id: "kr",
        labelKey: "guest.search.cities.kr",
        color: "#1f5fbf",
        cities: [
          { id: "seoul", name: "Seoul", lat: 37.5665, lng: 126.978, icon: "mountain" },
        ],
      },
      {
        id: "ae",
        labelKey: "guest.search.cities.ae",
        color: "#5b3fa0",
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
