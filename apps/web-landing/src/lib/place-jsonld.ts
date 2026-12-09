import type { PlaceDetail } from "@mesita/place-profile/types";

import { siteUrl } from "@/lib/site";

// A PLACE'S STRUCTURED DATA (MESITA-6441): the schema.org block Google reads
// for a rich result. Pure, so it can be pasted into Google's Rich Results
// Test as code. ONLY WHAT MESITA HOLDS, nothing invented: a field the place
// has no value for is left out, never guessed. No aggregateRating and no
// review: Google's stars are Google's data, not ours to restate.

/** The raw consumer-place-get row's fields PlaceDetail does not carry. */
export type PlaceJsonLdRow = {
  slug?: unknown;
  google_types?: unknown;
  hours?: unknown;
};

type Detail = Pick<
  PlaceDetail,
  | "name"
  | "address"
  | "city"
  | "lat"
  | "lng"
  | "photos"
  | "price_range"
  | "price_level"
  | "phone"
  | "hours"
>;

// Google's type words → schema.org's LocalBusiness kinds, first match in
// Google's own order (its first type is the primary one).
const KINDS: Array<[(t: string) => boolean, string]> = [
  [(t) => t === "bakery", "Bakery"],
  [
    (t) => t === "cafe" || t === "coffee_shop" || t === "cafeteria",
    "CafeOrCoffeeShop",
  ],
  [
    (t) =>
      t === "bar" ||
      t === "pub" ||
      t === "wine_bar" ||
      t === "bar_and_grill" ||
      t === "cocktail_bar",
    "BarOrPub",
  ],
  [
    (t) =>
      t === "restaurant" ||
      t.endsWith("_restaurant") ||
      t === "food_court" ||
      t === "diner",
    "Restaurant",
  ],
];

/** The schema.org @type for Google's types; LocalBusiness when none fits. */
export function placeSchemaType(googleTypes: unknown): string {
  const types = Array.isArray(googleTypes)
    ? googleTypes.filter((t): t is string => typeof t === "string")
    : [];
  for (const t of types) {
    for (const [match, kind] of KINDS) if (match(t)) return kind;
  }
  return "LocalBusiness";
}

const DAYS = [
  ["monday", "Monday"],
  ["tuesday", "Tuesday"],
  ["wednesday", "Wednesday"],
  ["thursday", "Thursday"],
  ["friday", "Friday"],
  ["saturday", "Saturday"],
  ["sunday", "Sunday"],
] as const;

/** "9:05" → "09:05"; anything that is no time of day → null. */
function hhmm(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min >= 60 || (h === 24 && min > 0)) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

/** The stored weekly `hours` ({monday: [{open, close}], …}) as
 *  OpeningHoursSpecification rows. A closed day has no row; a range that
 *  does not parse is dropped. An overnight range keeps closes < opens, which
 *  schema.org reads as closing the next day. */
export function openingHours(hours: unknown): Array<Record<string, string>> {
  if (!hours || typeof hours !== "object" || Array.isArray(hours)) return [];
  const h = hours as Record<string, unknown>;
  const out: Array<Record<string, string>> = [];
  for (const [key, day] of DAYS) {
    const ranges = Array.isArray(h[key]) ? (h[key] as unknown[]) : [];
    for (const r of ranges) {
      if (!r || typeof r !== "object") continue;
      const opens = hhmm((r as { open?: unknown }).open);
      const closes = hhmm((r as { close?: unknown }).close);
      if (!opens || !closes) continue;
      out.push({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: `https://schema.org/${day}`,
        opens,
        closes,
      });
    }
  }
  return out;
}

/** The place's one address, `/place/<slug>`, or null without a slug. */
export function placeCanonicalPath(slug: unknown): string | null {
  return typeof slug === "string" && slug.trim()
    ? `/place/${encodeURIComponent(slug.trim())}`
    : null;
}

/** The JSON-LD object for one place. */
export function placeJsonLd(
  row: PlaceJsonLdRow,
  place: Detail,
  canonicalPath: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": placeSchemaType(row.google_types),
    name: place.name,
    url: siteUrl(canonicalPath),
  };
  const street = place.address?.trim();
  const city = place.city?.trim();
  if (street || city) {
    out.address = {
      "@type": "PostalAddress",
      ...(street ? { streetAddress: street } : {}),
      ...(city ? { addressLocality: city } : {}),
    };
  }
  if (typeof place.lat === "number" && typeof place.lng === "number") {
    out.geo = {
      "@type": "GeoCoordinates",
      latitude: place.lat,
      longitude: place.lng,
    };
  }
  const hours = openingHours(row.hours ?? place.hours);
  if (hours.length) out.openingHoursSpecification = hours;
  const price =
    place.price_range?.trim() ||
    (place.price_level ? "$".repeat(place.price_level) : "");
  if (price) out.priceRange = price;
  const images = place.photos
    .filter((p) => typeof p === "string" && p.startsWith("https://"))
    .slice(0, 3);
  if (images.length) out.image = images;
  if (place.phone?.trim()) out.telephone = place.phone.trim();
  return out;
}

/** The JSON for a `<script type="application/ld+json">`: every "<" escaped,
 *  so no stored text can close the script. */
export function jsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
