// The place row shapes and their closed patch key sets (split from place-doc.ts,
// MESITA-7033): PlaceProfileRow, PlaceRow, the patch keys and the patch types
// Belt 1 of place-doc.ts's two-belt pattern types writePlace with. Pure: no
// imports, no database.

// ── PlaceProfileRow — a place's full row shape (places + its 1:1 tables) ──────────────────────────────────

/** How a guest reaches the place on Reservations (Pato 2026-08-25). */
type ServingChannel = "phone" | "whatsapp" | "instagram" | "web" | "none";

const SERVING_CHANNELS: readonly ServingChannel[] = [
  "phone",
  "whatsapp",
  "instagram",
  "web",
  "none",
];

export function isServingChannel(value: unknown): value is ServingChannel {
  return typeof value === "string" &&
    (SERVING_CHANNELS as readonly string[]).includes(value);
}

export type PlaceProfileRow = {
  id: string;
  created_at: string;
  updated_at: string;
  /** Google's name (MESITA-6669): a trigger copies place_google.google_name in. */
  name: string;
  /** Immutable once set — see the header. Settable only via mode: "insert". */
  google_place_id: string | null;
  category: string | null;
  /** Google categories: 1–3 catalog_membership slugs, model-inferred (MESITA-2827). */
  google_types: unknown;
  /** Google's own types as last fetched: the categories model's input. */
  google_source_types: unknown;
  /** Mesita Families, 1–7 place_families slugs (MESITA-2891); null = Undefined. Stored on places.family_keys. */
  family_keys: string[] | null;
  price_level: number | null;
  lat: number | null;
  lng: number | null;
  address: string | null;
  timezone: string | null;
  closes_at: string | null;
  phone: string | null;
  pitch: string | null;
  story: string | null;
  photos: string[];
  /** The owner's profile picture (MESITA-3528); null follows the cover. Stored on places.profile_photo; readPlaces answers it as the cover when null (raw: true returns it as stored). */
  profile_photo: string | null;
  website_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  whatsapp_url: string | null;
  opentable_url: string | null;
  uber_eats_url: string | null;
  google_maps_url: string | null;
  hours: unknown | null;
  /** pgvector literal, e.g. "[0.1,0.2,...]" — always a string on the JS side. */
  embedding: string | null;
  description: string | null;
  menu_pdf_url: string | null;
  tags: string[];
  /** Google atmosphere slugs. The Profile tags box. Not the Mesita catalog. */
  google_tags: string[];
  google_stars_overall: number | null;
  google_review_count: number | null;
  /** Foursquare's matched branch (MESITA-4515). Popularity is null until a refresh stores 0–1. */
  foursquare_place_id: string | null;
  foursquare_url: string | null;
  foursquare_popularity: number | null;
  foursquare_popularity_at: string | null;
  /** The matched place's Foursquare details, raw (MESITA-4552). Staff only. */
  foursquare_details: unknown | null;
  foursquare_details_at: string | null;
  /** Visiting hours (MESITA-5287): { source, at, share }; null = none yet. */
  visiting_hours: unknown | null;
  instagram_followers_count: number | null;
  menu_pdf_name: string | null;
  enriched_at: string | null;
  enrichment_sources: unknown | null;
  zone: string | null;
  city: string | null;
  facebook_followers: number | null;
  google_reviews: unknown | null;
  /** Google's structured location. Not an LLM rewrite. */
  google_address: unknown | null;
  /** Last sync of volatile review and social fields. */
  source_sync: unknown | null;
  menus: unknown | null;
  popular_times: unknown | null;
  products: unknown | null;
  category_label: string | null;
  embedding_source_text: string | null;
  /** Google's own label, refreshed by Google; Search's alias, never shown. */
  google_name: string | null;
  /** MESITA-1249: the materialized meter — see EnrichmentMapSchema. */
  enrichment: unknown;
  /** MESITA-2189: the Google place id resolved. Not an enrichment fact. */
  google_found: boolean;
  /** MESITA-2189: a live Instagram profile came back. */
  instagram_found: boolean;
  /** MESITA-2189: a Facebook page came back. */
  facebook_found: boolean;
  reservation_channel: ServingChannel | null;
  reservation_target: string | null;
  business_state: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | null;
  business_state_at: string | null;
  /** Description/Actions — LLM: this kind of place likely takes reservations. */
  reservations_enabled: boolean;
  prepay_enabled: boolean;
  payments_enabled: boolean;
};

export const PLACE_PROFILE_PATCH_KEYS = [
  "google_place_id",
  "category",
  "google_types",
  "google_source_types",
  "family_keys",
  "price_level",
  "lat",
  "lng",
  "address",
  "timezone",
  "closes_at",
  "phone",
  "pitch",
  "story",
  "photos",
  "profile_photo",
  "website_url",
  "instagram_url",
  "facebook_url",
  "whatsapp_url",
  "opentable_url",
  "uber_eats_url",
  "google_maps_url",
  "hours",
  "embedding",
  "description",
  "menu_pdf_url",
  "tags",
  "google_tags",
  "google_stars_overall",
  "google_review_count",
  "foursquare_place_id",
  "foursquare_url",
  "foursquare_popularity",
  "foursquare_popularity_at",
  "foursquare_details",
  "foursquare_details_at",
  "visiting_hours",
  "instagram_followers_count",
  "menu_pdf_name",
  "enriched_at",
  "enrichment_sources",
  "zone",
  "city",
  "facebook_followers",
  "google_reviews",
  "menus",
  "popular_times",
  "products",
  "google_address",
  "source_sync",
  "category_label",
  "embedding_source_text",
  "google_name",
  "name",
  "enrichment",
  "google_found",
  "instagram_found",
  "facebook_found",
  "reservation_channel",
  "reservation_target",
  "business_state",
  "business_state_at",
  "reservations_enabled",
  "prepay_enabled",
  "payments_enabled",
] as const satisfies readonly (keyof Omit<
  PlaceProfileRow,
  "id" | "created_at" | "updated_at"
>)[];

// Compile-time exhaustiveness the other direction — same discipline
// CONSUMER_PATCH_KEYS uses (borrowed from CRENUP_STEP_META, MESITA-1222): a
// field added to PlaceProfileRow and forgotten here fails the build, not a review.
type _MissingFromPlaceProfilePatchKeys = Exclude<
  keyof Omit<PlaceProfileRow, "id" | "created_at" | "updated_at">,
  typeof PLACE_PROFILE_PATCH_KEYS[number]
>;
const _assertNoMissingPlaceProfileKeys: _MissingFromPlaceProfilePatchKeys extends never ? true
  : ["PLACE_PROFILE_PATCH_KEYS is missing a field from PlaceProfileRow", _MissingFromPlaceProfilePatchKeys] = true;
void _assertNoMissingPlaceProfileKeys;

export type PlaceProfilePatch = Partial<Pick<PlaceProfileRow, typeof PLACE_PROFILE_PATCH_KEYS[number]>>;

// ── PlaceRow — the full `places` row shape ──────────────────────────────────

export type PlaceRow = {
  id: string;
  created_at: string;
  updated_at: string;
  slug: string;
  state: "active" | "paused" | "archived" | "building";
  content_state: "generating" | "ready" | "failed";
  currency: string;
  // `selected` (Mesita Selected, MESITA-2707) is neither written nor read
  // (MESITA-2925); the column waits for its drop.
};

export const PLACE_PATCH_KEYS = [
  "slug",
  "state",
  "content_state",
  "currency",
] as const satisfies readonly (keyof Omit<PlaceRow, "id" | "created_at" | "updated_at">)[];

type _MissingFromPlacePatchKeys = Exclude<
  keyof Omit<PlaceRow, "id" | "created_at" | "updated_at">,
  typeof PLACE_PATCH_KEYS[number]
>;
const _assertNoMissingPlaceKeys: _MissingFromPlacePatchKeys extends never ? true
  : ["PLACE_PATCH_KEYS is missing a field from PlaceRow", _MissingFromPlacePatchKeys] = true;
void _assertNoMissingPlaceKeys;

export type PlacePatch = Partial<Pick<PlaceRow, typeof PLACE_PATCH_KEYS[number]>>;

/** Everything one writePlace patch may carry: both key sets at once, which
 *  place-doc.ts splits over the five place tables. */
export type ProfilePatch = PlaceProfilePatch & PlacePatch;
