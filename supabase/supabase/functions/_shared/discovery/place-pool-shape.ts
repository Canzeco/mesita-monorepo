// The Feed's place shape (consumer-catalog-list). Was `recommender-pool-shape.ts` until
// MESITA-1048.

import type { WeeklyHours } from "../core/local-time.ts";

// Shape of a candidate place row: the public place projection.
export type PlaceProfileRow = {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  price_level: number | null;
  state: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  // IANA timezone string when enrichment filled it. Informational.
  timezone: string | null;
  closes_at: string | null;
  // Normalised weekly hours (see WeeklyHours / migrations 0008 + 20252120001).
  // Null when unenriched.
  hours: WeeklyHours | null;
  phone: string | null;
  pitch: string | null;
  story: string | null;
  description: string | null;
  zone: string | null;
  city: string | null;
  photos: string[] | null;
  [key: string]: unknown;
};
