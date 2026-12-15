// Which of the five place tables holds each writable column, and the columns
// renamed in the database (split from place-doc.ts, MESITA-7033). The write
// door splits a patch by it; the reader maps names through it. Pure: no database.

import { PLACE_PATCH_KEYS, PLACE_PROFILE_PATCH_KEYS } from "./place-row-shape.ts";

// ── Which table holds each column (MESITA-5494) ─────────────────────────────

/** The five tables a place lives in, split by writer (MESITA-5450). */
export type PlaceTable = "places" | "place_google" | "place_foursquare" | "place_enrichment" | "place_settings";

export type PlaceColumn = typeof PLACE_PROFILE_PATCH_KEYS[number] | typeof PLACE_PATCH_KEYS[number];

/** Every writable column's table. Each column kept its name when it moved. */
export const PLACE_COLUMN_TABLE: Record<PlaceColumn, PlaceTable> = {
  slug: "places",
  state: "places",
  content_state: "places",
  currency: "places",
  name: "places",
  lat: "places",
  lng: "places",
  address: "places",
  timezone: "places",
  zone: "places",
  city: "places",
  category: "places",
  category_label: "places",
  price_level: "places",
  family_keys: "places",
  tags: "places",
  phone: "places",
  hours: "places",
  closes_at: "places",
  pitch: "places",
  story: "places",
  description: "places",
  photos: "places",
  profile_photo: "places",
  menus: "places",
  menu_pdf_url: "places",
  menu_pdf_name: "places",
  products: "places",
  website_url: "places",
  instagram_url: "places",
  facebook_url: "places",
  whatsapp_url: "places",
  opentable_url: "places",
  uber_eats_url: "places",
  business_state: "places",
  business_state_at: "places",
  google_place_id: "place_google",
  google_name: "place_google",
  google_stars_overall: "place_google",
  google_review_count: "place_google",
  google_reviews: "place_google",
  google_types: "place_google",
  google_source_types: "place_google",
  google_tags: "place_google",
  google_address: "place_google",
  google_maps_url: "place_google",
  popular_times: "place_google",
  google_found: "place_google",
  foursquare_place_id: "place_foursquare",
  foursquare_url: "place_foursquare",
  foursquare_popularity: "place_foursquare",
  foursquare_popularity_at: "place_foursquare",
  foursquare_details: "place_foursquare",
  foursquare_details_at: "place_foursquare",
  enrichment: "place_enrichment",
  enrichment_sources: "place_enrichment",
  source_sync: "place_enrichment",
  enriched_at: "place_enrichment",
  embedding: "place_enrichment",
  embedding_source_text: "place_enrichment",
  visiting_hours: "place_enrichment",
  instagram_followers_count: "place_enrichment",
  facebook_followers: "place_enrichment",
  instagram_found: "place_enrichment",
  facebook_found: "place_enrichment",
  reservations_enabled: "place_settings",
  reservation_channel: "place_settings",
  reservation_target: "place_settings",
  prepay_enabled: "place_settings",
  payments_enabled: "place_settings",
};

/** The place columns renamed in the database (MESITA-5450 4d; Premier's
 *  level, MESITA-6215). Code and the JSON the apps read use the keys on the
 *  left; the door and the reader map them to the column on the right. */
export const PLACE_DB_COLUMN: Readonly<Record<string, string>> = {
  state: "status",
  content_state: "content_status",
  business_state: "business_status",
  boost_tier: "premier_tier",
};

/** A column's name in the database. */
export function placeDbColumn(column: string): string {
  return PLACE_DB_COLUMN[column] ?? column;
}

/** A `places` select list with the renamed columns aliased back: "id, state" → "id, state:status". */
export function placeDbSelect(select: string): string {
  return select.split(",").map((c) => c.trim()).filter(Boolean)
    .map((c) => (PLACE_DB_COLUMN[c] ? `${c}:${PLACE_DB_COLUMN[c]}` : c)).join(", ");
}
