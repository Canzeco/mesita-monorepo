// The place patch validator, Belt 2 of place-doc.ts's two-belt pattern (split
// from place-doc.ts, MESITA-7033): the runtime re-check of the closed key sets
// plus the stored-shape invariants that mirror the live CHECK constraints and
// enums. place-doc.ts's header carries the why. Pure: no database.

import { cleanGoogleTypes } from "../integrations/google/google-table-b.ts";
import { isNullableString, nullable } from "../core/doc-schema.ts";
import { GoogleReviewsSchema, PopularTimesSchema } from "./place-jsonb-schemas.ts";
import { EnrichmentMapSchema } from "./schema-catalog.ts";
import { VisitingHoursSchema } from "../discovery/visiting-hours.ts";
import {
  isServingChannel,
  PLACE_PATCH_KEYS,
  PLACE_PROFILE_PATCH_KEYS,
  type PlacePatch,
  type PlaceProfilePatch,
  type ProfilePatch,
} from "./place-row-shape.ts";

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
 * A place always has a name (MESITA-6669): the name trigger copies
 * google_name into `name`, and place_profiles_name_present refuses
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

type PlaceProfilePatchValidation =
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
const STATE_VALUES = new Set(["active", "paused", "archived", "building"]);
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

type PlacePatchValidation =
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

type ProfilePatchValidation =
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
