// The place aggregate — validator + THE write door (MESITA-1279, split from
// MESITA-1247 "Mesita as documents" §C). Since MESITA-5494 (backend refactor
// 4b) a place is five tables, split by writer, every column under its old name:
//   • places            the place itself: slug, state, content_state, currency,
//                        the Mesita name and every field Mesita/owner/operator says
//   • place_google      what Google says        • place_foursquare  what Foursquare says
//   • place_enrichment  what the Enricher measured or derived
//   • place_settings    the owner's switches (reservations, pay, payments)
// The four 1:1 rows exist from the place's birth (trigger places_children_init).
// `profiles` and `place_profiles` are views over them with their old columns,
// for readers only; this door never writes a view. A caller hands one patch
// (any mix of columns); writePlace validates it and splits it by
// PLACE_COLUMN_TABLE.
//
// THE TWO-BELT PATTERN (StampableCrenupStep, crenup-report.ts; see
// consumer-doc.ts for the fuller writeup):
//   Belt 1 — TypeScript. PlaceWriteArgs.patch is typed PlaceProfilePatch /
//     PlacePatch / ProfilePatch (closed key sets), not
//     Record<string, unknown>.
//   Belt 2 — runtime. validatePlaceProfilePatch / validatePlacePatch /
//     validateProfilePatch re-check the same closed key sets (HTTP JSON has
//     no compiler) plus the shape and range invariants below. A malformed
//     patch never reaches Postgres.
//
// LANDMINES CARRIED IN FROM REPO LAW (MESITA-1279's issue body), enforced
// here rather than rediscovered:
//   • `place_profiles.name` is the stored Mesita name (MESITA-2828; it was a
//     GENERATED coalesce(mesita_name, google_name) before). Three writers
//     only: Create seeds it, the name door (_shared/places/place-name-door.ts)
//     lands the Description step's inference, business-place-update takes
//     the operator's edit. `_shared/guards/place-name-writes.test.ts` source-scans
//     every other enrich-path write for a bare `name:`.
//   • `google_place_id` is the immutable external identity spine once set.
//     The one caller that ever WRITES it is the create path (save-place.ts,
//     mode: "insert"); no update call site in the codebase sets it.
//     writePlace() enforces the rule at the door: `google_place_id` in an
//     UPDATE patch is refused before validation even runs.
//
// THE INVARIANTS below mirror LIVE Postgres CHECK constraints (pulled via
// `pg_get_constraintdef` against the `place_profiles` / `places` tables, MESITA
// project) and the two tables' native Postgres enum columns (`place_state`,
// `content_state`, pulled via `pg_enum`) — not invented rules. Each group
// below names the constraint it mirrors. One invariant is only PARTIALLY checkable from a
// patch alone (place_profiles_name_present + the name-fallback trigger, see checkPlaceNameSourceInvariant)
// — Postgres, which sees the whole row, is the final authority there.
//
// Deliberately NOT here: URL shape (`isUrl`), hours structure
// (`sanitiseHours`), tag normalization, phone E.164 shape, category
// resolution. None of those are DB constraints — they are HTTP-input
// business rules business-place-update (and friends) already own and
// validate before a patch ever reaches this door. This validator checks the
// STORED SHAPE Postgres itself would reject, same posture consumer-doc.ts
// took for birthday / avatar_url.

import { cleanGoogleTypes } from "../integrations/google/google-table-b.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isNullableString, nullable } from "../core/doc-schema.ts";
import { GoogleReviewsSchema, PopularTimesSchema } from "./place-jsonb-schemas.ts";
import { EnrichmentMapSchema } from "./schema-catalog.ts";
import { VisitingHoursSchema } from "../discovery/visiting-hours.ts";
// ── PlaceProfileRow — the full `place_profiles` row shape ──────────────────────────────────

/** How a guest reaches the place on Reservations (Pato 2026-08-25). */
export type ServingChannel = "phone" | "whatsapp" | "instagram" | "web" | "none";

export const SERVING_CHANNELS: readonly ServingChannel[] = [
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
  /** The one Mesita name, stored (MESITA-2828). Blank ⇒ the trigger copies google_name. */
  name: string;
  /** Immutable once set — see the header. Settable only via mode: "insert". */
  google_place_id: string | null;
  category: string | null;
  /** Google categories: 1–3 catalog_membership slugs, model-inferred (MESITA-2827). */
  google_types: unknown;
  /** Google's own types as last fetched: the categories model's input. */
  google_source_types: unknown;
  /** Mesita Families, 1–7 place_families slugs (MESITA-2891); null = Undefined. Written on place_profiles only: the profiles view's INSTEAD OF trigger drops it. */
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
  /** The owner's profile picture (MESITA-3528); null follows the cover. Written on place_profiles only: the profiles view answers coalesce(profile_photo, photos[1]). */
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
  state: "active" | "paused" | "archived";
  content_state: "generating" | "ready" | "failed";
  currency: string;
  // `selected` (Mesita Selected, MESITA-2707) is no longer written or read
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

/** The `profiles` view's writable surface — both tables' patch keys at once. */
export type ProfilePatch = PlaceProfilePatch & PlacePatch;

// ── shape primitives ─────────────────────────────────────────────────────

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}
function isBoolean(v: unknown): v is boolean {
  return typeof v === "boolean";
}
function isNullableNumber(v: unknown): v is number | null {
  return v === null || (typeof v === "number" && Number.isFinite(v));
}
function isNullableRange(v: unknown, min: number, max: number): boolean {
  return v === null || (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max);
}
function isNullableNonNegInt(v: unknown): boolean {
  return v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);
}
function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}
/** jsonb columns: STORED SHAPE only — an object, an array, or null. */
function isJsonish(v: unknown): boolean {
  return v === null || (typeof v === "object");
}
function isNonNullEnum<T extends string>(v: unknown, legal: ReadonlySet<T>): v is T {
  return typeof v === "string" && legal.has(v as T);
}

// ── place_profiles_* field groups (mirrors the live CHECK constraints named) ───────

const PLACE_PLAIN_STRING_KEYS = new Set<string>([
  "category", "address", "timezone", "closes_at", "phone", "pitch",
  "story", "website_url", "instagram_url", "facebook_url",
  "whatsapp_url", "opentable_url", "uber_eats_url",
  "google_maps_url", "description",
  "menu_pdf_url", "menu_pdf_name",
  "zone", "city", "category_label",
  "embedding_source_text", "google_name", "name", "profile_photo",
  "reservation_target", "embedding",
  "google_place_id",
  "foursquare_place_id",
  "foursquare_url",
  "enriched_at", "business_state_at",
  "foursquare_popularity_at",
  "foursquare_details_at",
]);
const PLACE_UNRANGED_NUMBER_KEYS = new Set<string>(["lat", "lng"]);
// place_profiles_google_stars_overall_check — 0..5 inclusive, null allowed.
const PLACE_STAR_RATING_KEYS = new Set<string>(["google_stars_overall"]);
// place_profiles_google_review_count_check / place_profiles_instagram_followers_count_check
// / place_profiles_facebook_followers_check — >= 0, null allowed (a raw `col >= 0`
// CHECK still passes NULL under Postgres 3-valued logic).
const PLACE_NONNEG_INT_KEYS = new Set<string>([
  "google_review_count", "instagram_followers_count", "facebook_followers",
]);
// hours/enrichment_sources/menus/products stay opaque (isJsonish) — no
// schema exists for their internal shape yet. google_reviews/popular_times
// moved OUT of this set (MESITA-1247 reconciliation, see
// PLACE_SCHEMA_JSON_KEYS below): place-jsonb-schemas.ts already validates
// their content, and PR #1163 first shipped that validation only at two
// caller-side gates (enrich-synthesis-profile.ts, enrich-google-basics.ts)
// plus a competing, uncalled `update-place.ts` door — folding the same
// schemas in HERE, at the one real door, closes the gap for every OTHER
// caller these fields would otherwise pass through unvalidated (this
// door's own PLACE/PROFILE surfaces, save-place.ts's create insert, and
// any future writer), not just the two hand-patched call sites.
const PLACE_JSON_KEYS = new Set<string>([
  "hours", "enrichment_sources", "menus", "products", "google_address", "source_sync",
  "google_types", "google_source_types", "foursquare_details",
]);
// Content-validated JSONB keys — nullable() wraps each schema because the
// column itself is nullable and a patch clearing it to null must stay legal
// (place-jsonb-schemas.ts's own schemas reject bare `null`, by design, since
// they are also used where absence already means "don't touch this field").
const PLACE_SCHEMA_JSON_KEYS: Record<string, { parse(v: unknown): { ok: boolean; error?: string } }> = {
  google_reviews: nullable(GoogleReviewsSchema),
  popular_times: nullable(PopularTimesSchema),
  // MESITA-5287: null clears it; anything else must be a whole table.
  visiting_hours: VisitingHoursSchema,
  // NOT nullable — place_profiles.enrichment is NOT NULL with a default (MESITA-1249).
  enrichment: EnrichmentMapSchema,
};
const PLACE_STRING_ARRAY_KEYS = new Set<string>([
  "photos",
  "tags",
  "google_tags",
]);
// NOT NULL boolean column, default true (MESITA-1799). It joined
// PLACE_PROFILE_PATCH_KEYS in #1395 but never got a checkPlaceProfileField
// branch — every patch carrying it fell through to "unknown place field" and
// the WHOLE patch was rejected (latent until the 2026-08-29 EF redeploy sweep
// put the door in front of the live contents publish; caught and fixed the
// same day).
const PLACE_PROFILE_BOOLEAN_KEYS = new Set<string>([
  "reservations_enabled",
  "prepay_enabled",
  "payments_enabled",
  "google_found",
  "instagram_found",
  "facebook_found",
]);
const BUSINESS_STATE_VALUES = new Set(["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]);

function checkPlaceProfileField(key: string, v: unknown): string | null {
  if (PLACE_PROFILE_BOOLEAN_KEYS.has(key)) {
    return isBoolean(v) ? null : `${key} must be a boolean`;
  }
  if (PLACE_PLAIN_STRING_KEYS.has(key)) {
    return isNullableString(v) ? null : `${key} must be a string or null`;
  }
  if (PLACE_UNRANGED_NUMBER_KEYS.has(key)) {
    return isNullableNumber(v) ? null : `${key} must be a number or null`;
  }
  if (PLACE_STAR_RATING_KEYS.has(key)) {
    return isNullableRange(v, 0, 5) ? null : `${key} must be between 0 and 5, or null`;
  }
  if (PLACE_NONNEG_INT_KEYS.has(key)) {
    return isNullableNonNegInt(v) ? null : `${key} must be a non-negative integer, or null`;
  }
  if (key in PLACE_SCHEMA_JSON_KEYS) {
    const r = PLACE_SCHEMA_JSON_KEYS[key].parse(v);
    return r.ok ? null : `${key}: ${r.error}`;
  }
  if (PLACE_JSON_KEYS.has(key)) {
    return isJsonish(v) ? null : `${key} must be an object, an array, or null`;
  }
  if (PLACE_STRING_ARRAY_KEYS.has(key)) {
    return isStringArray(v) ? null : `${key} must be an array of strings`;
  }
  if (key === "family_keys") {
    return v === null || isStringArray(v)
      ? null
      : "family_keys must be an array of strings or null";
  }
  switch (key) {
    // place_profiles_price_level_check
    case "price_level":
      return isNullableRange(v, 1, 4) ? null : "price_level must be between 1 and 4, or null";
    case "foursquare_popularity":
      return isNullableRange(v, 0, 1) ? null : "foursquare_popularity must be between 0 and 1, or null";
    // place_profiles_business_state_check
    case "business_state":
      return v === null || (typeof v === "string" && BUSINESS_STATE_VALUES.has(v)) ? null
        : "business_state must be OPERATIONAL, CLOSED_TEMPORARILY, CLOSED_PERMANENTLY, or null";
    // place_profiles_reservation_channel_check
    case "reservation_channel":
      return v === null || isServingChannel(v) ? null
        : `${key} must be phone, whatsapp, instagram, web, none, or null`;
    default:
      return `unknown place field: ${key}`;
  }
}

/**
 * A place always has a name (MESITA-2828): the name-fallback trigger copies
 * google_name into a blank `name`, and place_profiles_name_present refuses
 * the row when both are blank. A PARTIAL mirror — Postgres checks the whole
 * row, but this door only ever sees one patch. The one case fully knowable
 * from a patch alone: both fields present in the SAME patch, both empty.
 * Anything involving the row's CURRENT value is Postgres's call.
 */
function checkPlaceNameSourceInvariant(patch: Record<string, unknown>): string | null {
  if (!("name" in patch) || !("google_name" in patch)) return null;
  const n = typeof patch.name === "string" ? patch.name.trim() : "";
  const g = typeof patch.google_name === "string" ? patch.google_name.trim() : "";
  if (!n && !g) {
    return "name and google_name cannot both be empty in the same patch " +
      "(place_profiles_name_present — the place would have no name)";
  }
  return null;
}

export type PlaceProfilePatchValidation =
  | { ok: true; patch: PlaceProfilePatch }
  | { ok: false; error: string };

export function validatePlaceProfilePatch(input: unknown): PlaceProfilePatchValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "place patch must be an object" };
  }
  const raw = input as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!(PLACE_PROFILE_PATCH_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `unknown place field: ${key}` };
    }
    const err = checkPlaceProfileField(key, raw[key]);
    if (err) return { ok: false, error: err };
    patch[key] = key === "google_types" || key === "google_source_types" ? cleanGoogleTypes(raw[key]) : raw[key];
  }
  const nameErr = checkPlaceNameSourceInvariant(patch);
  if (nameErr) return { ok: false, error: nameErr };
  return { ok: true, patch: patch as PlaceProfilePatch };
}

// ── places_* field groups (mirrors the live CHECK constraints named) ───────

const PLACE_NOTNULL_STRING_KEYS = new Set<string>(["slug", "currency"]);

// The live enums still carry lead / pending_review / pending_verification and
// queued until the profiles-view migration drops them; no writer sends one, so
// the door refuses them now (MESITA-2144).
const STATE_VALUES = new Set(["active", "paused", "archived"]);
const CONTENT_STATE_VALUES = new Set(["generating", "ready", "failed"]);

function checkPlaceField(key: string, v: unknown): string | null {
  if (PLACE_NOTNULL_STRING_KEYS.has(key)) {
    return isNonEmptyString(v) ? null : `${key} must be a non-empty string`;
  }
  switch (key) {
    // Postgres enum columns — NOT NULL at the type level.
    case "state":
      return isNonNullEnum(v, STATE_VALUES) ? null
        : `state must be one of ${[...STATE_VALUES].join(", ")}`;
    case "content_state":
      return isNonNullEnum(v, CONTENT_STATE_VALUES) ? null
        : `content_state must be one of ${[...CONTENT_STATE_VALUES].join(", ")}`;
    default:
      return `unknown place-row field: ${key}`;
  }
}

export type PlacePatchValidation =
  | { ok: true; patch: PlacePatch }
  | { ok: false; error: string };

export function validatePlacePatch(input: unknown): PlacePatchValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "place-row patch must be an object" };
  }
  const raw = input as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!(PLACE_PATCH_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `unknown place-row field: ${key}` };
    }
    const err = checkPlaceField(key, raw[key]);
    if (err) return { ok: false, error: err };
    patch[key] = raw[key];
  }
  return { ok: true, patch: patch as PlacePatch };
}

export type ProfilePatchValidation =
  | { ok: true; patch: ProfilePatch }
  | { ok: false; error: string };

/**
 * Validates a patch against the `profiles` view's combined writable surface
 * — place_profiles fields and places fields in the SAME patch, exactly what every
 * existing caller writing through that view already sends (the view's
 * INSTEAD OF trigger splits it across both tables in one statement; see the
 * file header). PLACE_PROFILE_PATCH_KEYS and PLACE_PATCH_KEYS are disjoint —
 * checked directly by
 * "place-doc.test.ts: PLACE_PROFILE_PATCH_KEYS and PLACE_PATCH_KEYS never collide".
 */
export function validateProfilePatch(input: unknown): ProfilePatchValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "profile patch must be an object" };
  }
  const raw = input as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    const isPlaceProfileKey = (PLACE_PROFILE_PATCH_KEYS as readonly string[]).includes(key);
    const isPlaceRowKey = (PLACE_PATCH_KEYS as readonly string[]).includes(key);
    if (!isPlaceProfileKey && !isPlaceRowKey) {
      return { ok: false, error: `unknown profile field: ${key}` };
    }
    const err = isPlaceProfileKey ? checkPlaceProfileField(key, raw[key]) : checkPlaceField(key, raw[key]);
    if (err) return { ok: false, error: err };
    patch[key] = key === "google_types" || key === "google_source_types" ? cleanGoogleTypes(raw[key]) : raw[key];
  }
  const nameErr = checkPlaceNameSourceInvariant(patch);
  if (nameErr) return { ok: false, error: nameErr };
  return { ok: true, patch: patch as ProfilePatch };
}

// ── Which table holds each column (MESITA-5494) ─────────────────────────────

/** The five tables a place lives in, split by writer (MESITA-5450). */
export type PlaceTable = "places" | "place_google" | "place_foursquare" | "place_enrichment" | "place_settings";

type PlaceColumn = typeof PLACE_PROFILE_PATCH_KEYS[number] | typeof PLACE_PATCH_KEYS[number];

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
 *  level, MESITA-6215). Code and the JSON the apps read keep the old names;
 *  the door and the reader map them. */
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

/** The 1:1 tables, in write order: Google last but one so its category wins, as before. */
const CHILD_TABLES: readonly Exclude<PlaceTable, "places">[] = [
  "place_foursquare",
  "place_enrichment",
  "place_settings",
  "place_google",
];

/** Splits a validated patch by table. */
export function splitPlacePatch(patch: Record<string, unknown>): Map<PlaceTable, Record<string, unknown>> {
  const out = new Map<PlaceTable, Record<string, unknown>>();
  for (const [key, value] of Object.entries(patch)) {
    const table = PLACE_COLUMN_TABLE[key as PlaceColumn];
    if (!table) continue;
    const part = out.get(table) ?? {};
    part[placeDbColumn(key)] = value;
    out.set(table, part);
  }
  return out;
}

/** Removes category (and its label) from a `places` part, to write after Google. */
function takeCategory(placesPart: Record<string, unknown>): Record<string, unknown> | null {
  if (!("category" in placesPart)) return null;
  const out: Record<string, unknown> = { category: placesPart.category };
  delete placesPart.category;
  if ("category_label" in placesPart) {
    out.category_label = placesPart.category_label;
    delete placesPart.category_label;
  }
  return out;
}

/** An update that names a category AND new Google types: the Google category wins when it maps.
 *  No caller guards such an update with onlyWhile/unlessWhile; they are not applied here. */
async function writeCategoryAfterGoogle(
  admin: SupabaseClient,
  args: Extract<PlaceWriteArgs, { mode: "update" }>,
  parts: Map<PlaceTable, Record<string, unknown>>,
  placesPart: Record<string, unknown>,
  category: Record<string, unknown>,
): Promise<PlaceWriteResult> {
  const before = await admin.from("places").select("category").eq("id", args.id).maybeSingle();
  if (before.error) return { ok: false, error: before.error.message, code: before.error.code };
  if (!before.data) return { ok: true, row: null };
  const placesOnly = Object.keys(placesPart).length > 0 ? placesPart : null;
  if (placesOnly) {
    const { error } = await admin.from("places").update(placesOnly).eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
  }
  const failed = await writeChildren(admin, args.id, parts);
  if (failed) return failed;
  const after = await admin.from("places").select("category").eq("id", args.id).maybeSingle();
  if (after.error) return { ok: false, error: after.error.message, code: after.error.code };
  if ((after.data as { category?: unknown } | null)?.category === (before.data as { category?: unknown }).category) {
    const { error } = await admin.from("places").update(category).eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
  }
  if (!args.select) return { ok: true, row: null };
  const { data, error } = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: data as unknown as Record<string, unknown> | null };
}

/** A stamp-guarded update (MESITA-6260): the check and every table's write are
 *  one place_write call, so nothing can land between them. It takes no
 *  content_state guard and no Google-category handoff: its one caller, the
 *  Enrich commit, sends neither. */
async function writeIfUnchanged(
  admin: SupabaseClient,
  args: Extract<PlaceWriteArgs, { mode: "update" }>,
  parts: Map<PlaceTable, Record<string, unknown>>,
): Promise<PlaceWriteResult> {
  const googlePart = parts.get("place_google") ?? {};
  if (args.onlyWhile || args.unlessWhile || "google_types" in googlePart || "google_source_types" in googlePart) {
    return { ok: false, error: "a stamp-guarded write takes no content_state guard and no Google types" };
  }
  if (Object.keys(parts.get("places") ?? {}).length === 0) {
    return { ok: false, error: "a stamp-guarded write needs a places column" };
  }
  const { data, error } = await admin.rpc("place_write", {
    p_id: args.id,
    p_parts: Object.fromEntries(parts),
    p_expect_updated_at: args.onlyIfUpdatedAt,
  });
  if (error) return { ok: false, error: error.message, code: error.code };
  const answer = data as { ok?: boolean; code?: string } | null;
  if (answer?.ok !== true) {
    return answer?.code === "stale"
      ? { ok: false, error: "the place changed since the stamp", code: "stale" }
      : { ok: false, error: "no row" };
  }
  if (!args.select) return { ok: true, row: null };
  const read = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
  if (read.error) return { ok: false, error: read.error.message, code: read.error.code };
  return { ok: true, row: read.data as unknown as Record<string, unknown> | null };
}

// ── writePlace — THE write door ─────────────────────────────────────────────

export type PlaceWriteResult =
  | { ok: true; row: Record<string, unknown> | null }
  | { ok: false; error: string; code?: string };

type SelectMode = "single" | "maybeSingle";

export type PlaceWriteArgs =
  | {
    mode: "insert";
    /** The place's id; omitted, Postgres picks one. */
    id?: string;
    /** Must carry slug and name (or google_name). */
    patch: ProfilePatch;
    /** Columns of `places` to read back from the insert. */
    select?: string;
    selectMode?: SelectMode;
    /** Insert-only (MESITA-5180): the place_creation_payments row whose paid
     *  create mints this place. Not a patch key, so no editor can write it. */
    creationPaymentId?: string;
  }
  | {
    mode: "update";
    id: string;
    patch: ProfilePatch;
    /** Columns of `places` to read back. */
    select?: string;
    selectMode?: SelectMode;
    /** Match only a row still in this content_state. A row that already left it is not written. */
    onlyWhile?: "generating";
    /** Match only a row NOT in this content_state: a claim that loses to a run already in flight. */
    unlessWhile?: "generating";
    /** Write only while places.updated_at still equals this stamp, in the same
     *  SQL call as the write (MESITA-6260). A row that moved answers code
     *  "stale" and nothing is written. Needs a `places` column in the patch. */
    onlyIfUpdatedAt?: string;
  }
  | { mode: "delete"; id: string };

/** The business console's field pins (MESITA-2029): merge these pins into
 *  `enrichment_sources.pins` in one SQL call (place_enrichment_pins_merge,
 *  MESITA-6184), so a concurrent write to another key or another pin is never
 *  dropped. It lives here so this file stays the one writer of
 *  place_enrichment (MESITA-5448); field-correction-writer.ts builds the pins. */
export async function writePlaceEnrichmentPins(
  admin: SupabaseClient,
  placeId: string,
  pins: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const { data, error } = await admin.rpc("place_enrichment_pins_merge", { p_place: placeId, p_pins: pins });
  if (error) return { error };
  if ((data as { ok?: boolean } | null)?.ok !== true) return { error: { message: "place_enrichment row missing" } };
  return { error: null };
}

/** The owner's operator-field marks (MESITA-2829): mark and clear in one SQL
 *  call that locks the row (place_operator_fields_apply, MESITA-6184). */
export async function writePlaceOperatorFields(
  admin: SupabaseClient,
  placeId: string,
  change: { mark: readonly string[]; clear: readonly string[] },
): Promise<{ ok: true; fields: string[] } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("place_operator_fields_apply", {
    p_place: placeId,
    p_mark: [...change.mark],
    p_clear: [...change.clear],
  });
  if (error) return { ok: false, error: error.message };
  const answer = data as { ok?: boolean; fields?: unknown } | null;
  if (answer?.ok !== true || !Array.isArray(answer.fields)) return { ok: false, error: "place_enrichment row missing" };
  return { ok: true, fields: answer.fields.filter((f): f is string => typeof f === "string") };
}

/** The Visiting hours backfill's stamp (MESITA-6180): these places were tried
 *  and built no table, so the next run reads the never-tried first. It lives
 *  here so this file stays the one writer of place_enrichment. */
export async function writeVisitingHoursAttempts(
  admin: SupabaseClient,
  placeIds: string[],
  at: string,
): Promise<{ error: { message: string } | null }> {
  if (placeIds.length === 0) return { error: null };
  const { error } = await admin
    .from("place_enrichment")
    .update({ visiting_hours_attempted_at: at })
    .in("place_id", placeIds);
  return { error };
}

/** The owner's payment switches (business payment-switch.ts builds the stamp).
 *  Update the row, insert only when there is none (MESITA-3603): an upsert's
 *  INSERT half is CHECKed before ON CONFLICT, with the column defaults. Every
 *  place has its row from birth (places_children_init), so the insert is the
 *  fallback for a place older than that. */
export async function writePlaceSwitches(
  admin: SupabaseClient,
  placeId: string,
  stamp: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const updated = await admin.from("place_settings").update(stamp).eq("place_id", placeId).select("place_id");
  if (updated.error || (updated.data?.length ?? 0) > 0) return { error: updated.error };
  const { error } = await admin.from("place_settings").insert({ place_id: placeId, ...stamp });
  return { error };
}

type Built = { data: unknown; error: { message: string; code?: string } | null };

async function finish(
  builder: { select(cols: string): { single(): PromiseLike<Built>; maybeSingle(): PromiseLike<Built> } } & PromiseLike<Built>,
  select: string | undefined,
  selectMode: SelectMode,
): Promise<PlaceWriteResult> {
  if (select) {
    const withSelect = builder.select(select);
    const { data, error } = selectMode === "maybeSingle" ? await withSelect.maybeSingle() : await withSelect.single();
    if (error) return { ok: false, error: error.message, code: error.code };
    return { ok: true, row: data as Record<string, unknown> | null };
  }
  const { error } = await builder;
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: null };
}

/** Writes the 1:1 parts. Every place has all four rows from birth (places_children_init). */
async function writeChildren(
  admin: SupabaseClient,
  id: string,
  parts: Map<PlaceTable, Record<string, unknown>>,
): Promise<PlaceWriteResult | null> {
  for (const table of CHILD_TABLES) {
    const part = parts.get(table);
    if (!part) continue;
    const { data, error } = await admin.from(table).update(part).eq("place_id", id).select("place_id");
    if (error) return { ok: false, error: error.message, code: error.code };
    // A place that does not exist has no 1:1 row: say so instead of reporting success.
    if (Array.isArray(data) && data.length === 0) return { ok: false, error: "no row" };
  }
  return null;
}

/**
 * THE place aggregate's write door. Every insert/update/delete of a place —
 * `places` and its four 1:1 tables — goes through this: the patch is checked
 * against the aggregate's closed key set and invariants, then split by the
 * table that holds each column (PLACE_COLUMN_TABLE). `places` is written
 * first (its row decides whether a guarded update matches), the 1:1 tables
 * after, Google last so a new Google category wins over a category in the
 * same patch, as it did when one trigger saw both. An unguarded update that
 * spans more than one table is ONE transaction (place_write, MESITA-6184): a
 * failed 1:1 write rolls the `places` write back. A guarded update, a category
 * after Google and an insert are still separate calls: a failed 1:1 write
 * after a written `places` row returns the error; an insert that fails after
 * its `places` row deletes that row again (and logs it when that delete fails).
 * `select` reads columns of `places` back.
 */
export async function writePlace(
  admin: SupabaseClient,
  args: PlaceWriteArgs,
): Promise<PlaceWriteResult> {
  if (args.mode === "delete") {
    const { error } = await admin.from("places").delete().eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
    return { ok: true, row: null };
  }

  // google_place_id is the immutable identity spine once set (see header) —
  // only mode: "insert" may write it.
  if (args.mode === "update" && "google_place_id" in (args.patch as Record<string, unknown>)) {
    return {
      ok: false,
      error: "google_place_id is immutable once set — only the create path may write it",
    };
  }

  const validated = validateProfilePatch(args.patch);
  if (!validated.ok) return { ok: false, error: validated.error };
  const patch: Record<string, unknown> = { ...validated.patch };
  // A blank name follows Google's label. The trigger reads the stored label,
  // so a new label in the same patch is applied here.
  if (typeof patch.name === "string" && !patch.name.trim() && typeof patch.google_name === "string") {
    patch.name = patch.google_name.trim();
  }
  const parts = splitPlacePatch(patch);
  const placesPart = parts.get("places") ?? {};
  const selectMode = args.selectMode ?? "single";

  if (args.mode === "insert") {
    if (!("name" in placesPart) && typeof patch.google_name === "string") {
      placesPart.name = patch.google_name.trim();
    }
    // The category waits for Google: a Google category in the same patch wins,
    // as it did when one trigger saw both columns.
    const category = takeCategory(placesPart);
    const row: Record<string, unknown> = {
      ...(args.id ? { id: args.id } : {}),
      ...placesPart,
      ...(args.creationPaymentId ? { creation_payment_id: args.creationPaymentId } : {}),
    };
    const select = placeDbSelect(args.select && !/\bid\b/.test(args.select) ? `id, ${args.select}` : args.select ?? "id");
    const inserted = await finish(admin.from("places").insert(row), select, "single");
    if (!inserted.ok || !inserted.row) return inserted.ok ? { ok: false, error: "no row" } : inserted;
    const id = inserted.row.id as string;
    let failed = await writeChildren(admin, id, parts);
    if (!failed && category) {
      const { error } = await admin.from("places").update(category).eq("id", id).eq("category", "undefined");
      if (error) failed = { ok: false, error: error.message, code: error.code };
    }
    if (failed) {
      // Compensate: a create leaves a whole place or none.
      const undo = await admin.from("places").delete().eq("id", id);
      if (undo.error) {
        console.error(JSON.stringify({
          event: "place_insert_rollback_failed",
          place: id,
          error: undo.error.message,
          cause: failed.ok ? null : failed.error,
        }));
      }
      return failed;
    }
    return { ok: true, row: args.select ? inserted.row : null };
  }

  // mode === "update"
  if (args.onlyIfUpdatedAt) return await writeIfUnchanged(admin, args, parts);
  const googlePart = parts.get("place_google") ?? {};
  if ("google_types" in googlePart || "google_source_types" in googlePart) {
    const category = takeCategory(placesPart);
    if (category) return await writeCategoryAfterGoogle(admin, args, parts, placesPart, category);
  }
  const guarded = !!(args.onlyWhile || args.unlessWhile);
  if (!guarded && parts.size > 1) {
    const { data, error } = await admin.rpc("place_write", { p_id: args.id, p_parts: Object.fromEntries(parts) });
    if (error) return { ok: false, error: error.message, code: error.code };
    if ((data as { ok?: boolean } | null)?.ok !== true) return { ok: false, error: "no row" };
    if (!args.select) return { ok: true, row: null };
    const read = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
    if (read.error) return { ok: false, error: read.error.message, code: read.error.code };
    return { ok: true, row: read.data as unknown as Record<string, unknown> | null };
  }
  if (Object.keys(placesPart).length > 0 || guarded || args.select) {
    let builder = Object.keys(placesPart).length > 0
      ? admin.from("places").update(placesPart).eq("id", args.id)
      : null;
    if (builder) {
      if (args.onlyWhile) builder = builder.eq("content_status", args.onlyWhile);
      if (args.unlessWhile) builder = builder.neq("content_status", args.unlessWhile);
      const needRow = guarded || !!args.select;
      const res = await finish(builder, needRow ? placeDbSelect(args.select ?? "id") : undefined, needRow ? "maybeSingle" : selectMode);
      if (!res.ok) return res;
      if (needRow && !res.row) {
        // A guarded update that matched nothing writes nothing else.
        if (selectMode === "single" && args.select && !guarded) return { ok: false, error: "no row" };
        return { ok: true, row: null };
      }
      const failed = await writeChildren(admin, args.id, parts);
      if (failed) return failed;
      return { ok: true, row: args.select ? res.row : null };
    }
    // No `places` column in the patch: the guard and the read-back look at the row as it is.
    let read = admin.from("places").select(placeDbSelect(args.select ?? "id")).eq("id", args.id);
    if (args.onlyWhile) read = read.eq("content_status", args.onlyWhile);
    if (args.unlessWhile) read = read.neq("content_status", args.unlessWhile);
    const { data, error } = await read.maybeSingle();
    if (error) return { ok: false, error: error.message, code: error.code };
    if (!data) {
      if (selectMode === "single" && args.select && !guarded) return { ok: false, error: "no row" };
      return { ok: true, row: null };
    }
    const failed = await writeChildren(admin, args.id, parts);
    if (failed) return failed;
    return { ok: true, row: args.select ? data as unknown as Record<string, unknown> : null };
  }
  const failed = await writeChildren(admin, args.id, parts);
  if (failed) return failed;
  return { ok: true, row: null };
}

/**
 * Compare-and-swap of place_enrichment.enrichment (MESITA-6176): writes `next`
 * only while the stored map still equals `expected` (null = nothing stored),
 * so two stages merging the step map at once cannot drop each other's pieces.
 * `swapped` is false when another writer got there first.
 */
export async function swapEnrichmentMap(
  admin: SupabaseClient,
  placeId: string,
  expected: unknown | null,
  next: unknown,
): Promise<{ ok: true; swapped: boolean } | { ok: false; error: string }> {
  const base = admin.from("place_enrichment").update({ enrichment: next }).eq("place_id", placeId);
  const { data, error } = await (expected === null
    ? base.is("enrichment", null)
    : base.eq("enrichment", JSON.stringify(expected))).select("place_id");
  if (error) return { ok: false, error: error.message };
  return { ok: true, swapped: (data ?? []).length > 0 };
}
