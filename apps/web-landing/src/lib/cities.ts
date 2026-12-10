// THE CITIES SHORTCUT (MESITA-6504, Pato 2026-12-09: "its not a list of
// places, but a shortcut to the city on the map, almost as saved locations";
// "just mention the place and its a shortcut to teleport there"). Three
// countries only: Mexico, the United States and Canada (MESITA-6562, Pato
// 2026-12-10: "cities only Mexico USA Canada"). A fixed
// list of city centres: picking one flies the map there and the map loads
// that area as any move does. No counts: nothing here asks the backend.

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
  /** The circle behind the mark; dark enough for a white mark. */
  color: string;
};

export type Country = {
  id: "mx" | "us" | "ca";
  /** i18n key of the country's name. */
  labelKey: string;
  cities: City[];
};

export const COUNTRIES: Country[] = [
  {
    id: "mx",
    labelKey: "guest.search.cities.mx",
    cities: [
      { id: "monterrey", name: "Monterrey", lat: 25.6866, lng: -100.3161, icon: "mountain", color: "#3f6f9e" },
      { id: "cdmx", name: "Ciudad de México", lat: 19.4326, lng: -99.1332, icon: "landmark", color: "#b54a3f" },
      { id: "guadalajara", name: "Guadalajara", lat: 20.6597, lng: -103.3496, icon: "church", color: "#a8741f" },
      { id: "puebla", name: "Puebla", lat: 19.0414, lng: -98.2063, icon: "castle", color: "#4b7d4a" },
      { id: "queretaro", name: "Querétaro", lat: 20.5888, lng: -100.3899, icon: "building", color: "#7a5aa8" },
      { id: "merida", name: "Mérida", lat: 20.9674, lng: -89.5926, icon: "sun", color: "#a86a35" },
      { id: "cancun", name: "Cancún", lat: 21.1619, lng: -86.8515, icon: "waves", color: "#2f7f8a" },
      { id: "oaxaca", name: "Oaxaca", lat: 17.0732, lng: -96.7266, icon: "palm", color: "#a84860" },
    ],
  },
  {
    id: "us",
    labelKey: "guest.search.cities.us",
    cities: [
      { id: "los-angeles", name: "Los Angeles", lat: 34.0522, lng: -118.2437, icon: "palm", color: "#4b7d4a" },
      { id: "new-york", name: "New York", lat: 40.7128, lng: -74.006, icon: "building", color: "#a86a35" },
      { id: "miami", name: "Miami", lat: 25.7617, lng: -80.1918, icon: "waves", color: "#2f7f8a" },
      { id: "houston", name: "Houston", lat: 29.7604, lng: -95.3698, icon: "landmark", color: "#8a5433" },
      { id: "san-antonio", name: "San Antonio", lat: 29.4241, lng: -98.4936, icon: "castle", color: "#a84860" },
      { id: "chicago", name: "Chicago", lat: 41.8781, lng: -87.6298, icon: "mountain", color: "#b54a3f" },
    ],
  },
  {
    id: "ca",
    labelKey: "guest.search.cities.ca",
    cities: [
      { id: "toronto", name: "Toronto", lat: 43.6532, lng: -79.3832, icon: "building", color: "#3f6f9e" },
      { id: "vancouver", name: "Vancouver", lat: 49.2827, lng: -123.1207, icon: "mountain", color: "#4b7d4a" },
      { id: "montreal", name: "Montréal", lat: 45.5019, lng: -73.5674, icon: "church", color: "#b54a3f" },
      { id: "calgary", name: "Calgary", lat: 51.0447, lng: -114.0719, icon: "sun", color: "#a86a35" },
    ],
  },
];
