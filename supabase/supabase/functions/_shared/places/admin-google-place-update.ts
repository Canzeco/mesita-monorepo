// Admin Update (MESITA-2737): refresh Google factuals. Update never touches
// the gallery (MESITA-3931, Pato: "make update button to never update Google
// place image"): photos are Enrich's on a place with no owner, the owner's on
// an owned one. It fetches no Google photo and mirrors nothing.
// Never writes Mesita editorial fields.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fetchGoogleBasics, type GoogleBasics } from "../enrich/enrich-google-basics.ts";
import { writePlace } from "./place-doc.ts";
import { googleTypesPrimaryFirst } from "../integrations/google/google-table-b.ts";
import { GOOGLE_ID_GONE, googlePlacesKeyOrNull } from "../integrations/google/google-places.ts";
import { activeFieldPins, readFieldPins, stripPinnedColumns } from "../enrich/enrich-corrections.ts";
import { readPlaces } from "./place-read.ts";
import { errorMessage } from "../core/errors.ts";
import { changeGoogleId, factsOf, findNewGoogleId, writeGoogleCheck } from "./google-ids.ts";

const BUSINESS_STATES = new Set(["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]);

/** Keys the Update path must never send to writePlace. */
const GOOGLE_UPDATE_FORBIDDEN_COLUMNS = [
  "photos",
  // The name follows google_name by trigger (MESITA-6669).
  "name",
  "description",
  "enriched_at",
  "embedding",
  "embedding_source_text",
  // Update writes google_source_types; the taxonomy trigger derives the
  // Google categories and the shown category from it (MESITA-2836). The
  // families are the Description step's or an editor's (MESITA-2891), never
  // Google's. None of the four is patched.
  "google_types",
  "category",
  "category_label",
  "family_keys",
  // The Mesita Zone is the Description step's inference (MESITA-2937), not
  // Google's neighborhood: a Google refetch leaves it alone.
  "zone",
] as const;

export function assertGoogleUpdatePatchSafe(patch: Record<string, unknown>): void {
  for (const key of GOOGLE_UPDATE_FORBIDDEN_COLUMNS) {
    if (key in patch) {
      throw new Error(`google update patch must not include ${key}`);
    }
  }
}

/**
 * Build the place patch (places + place_google columns) from a Google basics fetch (before pins).
 * The gallery is never in it: Update writes no photos (MESITA-3931).
 * Nor is Google's five-review list: the review list is Enrich's and Update
 * Reviews' (Apify, 100 newest), and Google's five would replace it (MESITA-3844).
 * Google's own types land in google_source_types, primary first; the trigger
 * turns them into the Google categories (MESITA-2836) and the view into the
 * families (MESITA-2834), so a refetch refreshes all three through one column.
 */
export function googleBasicsToUpdatePatch(input: {
  basics: GoogleBasics;
  businessStatus: string | null;
  googlePrimaryType: string | null;
  googleTypes: string[];
  now: string;
}): Record<string, unknown> {
  const googleTypes = googleTypesPrimaryFirst(input.googlePrimaryType, input.googleTypes);
  const patch: Record<string, unknown> = {
    google_name: input.basics.google_name,
    price_level: input.basics.price_level,
    lat: input.basics.lat,
    lng: input.basics.lng,
    address: input.basics.address,
    city: input.basics.city,
    timezone: input.basics.timezone,
    closes_at: input.basics.closes_at,
    hours: input.basics.hours,
    phone: input.basics.phone,
    pitch: input.basics.pitch,
    story: input.basics.story,
    website_url: input.basics.website_url,
    instagram_url: input.basics.instagram_url,
    facebook_url: input.basics.facebook_url,
    whatsapp_url: input.basics.whatsapp_url,
    opentable_url: input.basics.opentable_url,
    uber_eats_url: input.basics.uber_eats_url,
    google_maps_url: input.basics.google_maps_url,
    google_stars_overall: input.basics.google_stars_overall,
    google_review_count: input.basics.google_review_count,
    google_tags: input.basics.google_tags,
    google_source_types: googleTypes,
  };
  const status = (input.businessStatus ?? "").trim().toUpperCase();
  if (BUSINESS_STATES.has(status)) {
    patch.business_state = status;
    patch.business_state_at = input.now;
  }
  assertGoogleUpdatePatchSafe(patch);
  return patch;
}

/**
 * Update's write rule (MESITA-3844), the same rule Enrich keeps in its own
 * backend: an empty value (null, blank, an empty list) never blanks a filled
 * column — a Google listing with no Instagram must not wipe the one Enrich
 * found — and a field a person pinned (enrich-corrections.ts: 90 days; a place team's own edit never expires) is kept.
 */
export function keepFilledAndPinned(
  patch: Record<string, unknown>,
  enrichmentSources: unknown,
  now = new Date(),
): { patch: Record<string, unknown>; pinned: string[] } {
  const filled: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    filled[key] = value;
  }
  const kept = stripPinnedColumns(filled, activeFieldPins(readFieldPins(enrichmentSources), now), now);
  return { patch: kept.update, pinned: kept.skipped };
}

/**
 * A Fast Update snapshot. Only a review count that is actually written
 * (present, finite, zero allowed). A missing count, a failed fetch, or a
 * pinned count never reaches this: those values are not in the patch.
 * Stars are stored when the patch has them.
 */
export function reviewSnapshotFromPatch(
  patch: Record<string, unknown>,
  googlePlaceId: string,
  observedAt: string,
): { googlePlaceId: string; observedAt: string; reviewCount: number; stars: number | null } | null {
  if (!("google_review_count" in patch)) return null;
  const count = patch.google_review_count;
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return null;
  const id = googlePlaceId.trim();
  if (!id || !observedAt) return null;
  const stars = patch.google_stars_overall;
  return {
    googlePlaceId: id,
    observedAt,
    reviewCount: Math.round(count),
    stars: typeof stars === "number" && Number.isFinite(stars) ? stars : null,
  };
}

/** The one write of a Fast Update snapshot row (google_review_observations).
 *  Returns the error message, or null when written. */
export async function writeReviewObservation(
  admin: SupabaseClient,
  placeId: string,
  snapshot: NonNullable<ReturnType<typeof reviewSnapshotFromPatch>>,
): Promise<string | null> {
  const { error } = await admin.from("google_review_observations").upsert({
    place_id: placeId,
    google_place_id: snapshot.googlePlaceId,
    observed_at: snapshot.observedAt,
    review_count: snapshot.reviewCount,
    stars: snapshot.stars,
  }, { onConflict: "place_id,observed_at", ignoreDuplicates: true });
  return error ? error.message : null;
}

/** True when this fetch is at least as new as the place's last Fast Update.
 *  An older request that finishes later must not overwrite the newer row. */
export function fastUpdateShouldWrite(
  storedAt: string | null | undefined,
  observedAt: string,
): boolean {
  if (!storedAt) return true;
  const stored = Date.parse(storedAt);
  const next = Date.parse(observedAt);
  if (!Number.isFinite(stored) || !Number.isFinite(next)) return true;
  return stored <= next;
}

function lastGoogleUpdateAt(sourceSync: unknown): string | null {
  if (!sourceSync || typeof sourceSync !== "object") return null;
  const at = (sourceSync as Record<string, unknown>).lastGoogleUpdateAt;
  return typeof at === "string" && at.trim() ? at : null;
}

const LOST_ID = "Google no longer knows this place's ID, and no single listing matches it. Set the new ID on the place's Admin tab.";
const TAKEN_ID = "Google's new ID for this place already belongs to another Mesita place.";
const LOST_RETRY_DAYS = 30;

/** Was the search for this place's lost ID last run long enough ago? */
async function lostIdMayRetry(admin: SupabaseClient, placeId: string, now: string): Promise<boolean> {
  const { data, error } = await admin.from("place_google_checks").select("problem, problem_at").eq("place_id", placeId).maybeSingle();
  if (error) return false;
  const row = data as { problem: string | null; problem_at: string | null } | null;
  if ((row?.problem !== "gone" && row?.problem !== "taken") || !row.problem_at) return true;
  return Date.parse(now) - Date.parse(row.problem_at) > LOST_RETRY_DAYS * 86_400_000;
}

type GooglePlaceUpdateResult =
  | { ok: false; status: number; error: string; code?: string }
  | {
    ok: true;
    updatedAt: string;
    pinned: string[];
    businessStatus: string | null;
  };

export async function runGooglePlaceUpdate(
  admin: SupabaseClient,
  placeId: string,
  opts: {
    /** The caller's name, stamped as source_sync.lastGoogleUpdateVia. */
    via: string;
    /** Staff and the daily check search again for a lost ID every time; a
     *  guest's view does it once in LOST_RETRY_DAYS (MESITA-7107). */
    searchAgain?: boolean;
    env?: { get(name: string): string | undefined };
    now?: string;
  },
): Promise<GooglePlaceUpdateResult> {
  const now = opts.now ?? new Date().toISOString();

  const { data: profile, error: profileErr } = await readPlaces(
    admin,
    "google_place_id, enrichment_sources, source_sync, google_name, name, lat, lng, address, phone",
    { raw: true },
  )
    .eq("id", placeId)
    .maybeSingle();
  if (profileErr) return { ok: false, status: 500, error: profileErr.message };
  if (!profile) return { ok: false, status: 404, error: "Place not found" };

  let googlePlaceId = typeof profile.google_place_id === "string"
    ? profile.google_place_id.trim()
    : "";
  if (!googlePlaceId) {
    return { ok: false, status: 400, code: "no_google_id", error: "This place has no Google place id" };
  }

  const { data: placeRow, error: placeErr } = await admin
    .from("places")
    .select("content_state:content_status")
    .eq("id", placeId)
    .maybeSingle();
  if (placeErr) return { ok: false, status: 500, error: placeErr.message };
  if (placeRow?.content_state === "generating") {
    return {
      ok: false,
      status: 409,
      code: "enriching",
      error: "Cannot update Google data while enrichment is in flight.",
    };
  }

  const key = googlePlacesKeyOrNull(opts.env ?? Deno.env);
  if (!key) {
    return { ok: false, status: 503, code: "no_key", error: "Google Places is not configured." };
  }

  // No photos: Update never touches the gallery (MESITA-3931).
  let google = await fetchGoogleBasics(googlePlaceId, key, { maxPhotos: 0 });
  // Google no longer knows the ID (MESITA-7107): search the place again, and
  // go on under its new ID when exactly one listing is it.
  if (!google.ok && google.code === GOOGLE_ID_GONE && (opts.searchAgain || await lostIdMayRetry(admin, placeId, now))) {
    const found = await findNewGoogleId(admin, { id: placeId, googlePlaceId, facts: factsOf(profile) }, key);
    if ("error" in found) return { ok: false, status: 503, code: "google_unavailable", error: found.error };
    if (found.id) {
      googlePlaceId = found.id;
      google = await fetchGoogleBasics(googlePlaceId, key, { maxPhotos: 0 });
    }
  }
  if (!google.ok) {
    return { ok: false, status: google.status, code: google.code, error: google.code === GOOGLE_ID_GONE ? LOST_ID : google.error };
  }
  // Google answered a newer ID for the one asked: the same listing.
  const answeredId = google.basics.google_place_id;
  if (answeredId !== googlePlaceId) {
    let outcome: Awaited<ReturnType<typeof changeGoogleId>>;
    try {
      outcome = await changeGoogleId(admin, { placeId, from: googlePlaceId, to: answeredId, source: "google" });
    } catch (err) {
      return { ok: false, status: 500, error: errorMessage(err) };
    }
    if (outcome === "taken") return { ok: false, status: 409, code: "google_id_taken", error: TAKEN_ID };
    if (outcome === "enriching") return { ok: false, status: 409, code: "enriching", error: "This place is being rebuilt. Try again when it ends." };
    if (outcome !== "changed" && outcome !== "same") {
      return { ok: false, status: 409, code: "google_id_stale", error: "This place's Google ID changed meanwhile. Try again." };
    }
    googlePlaceId = answeredId;
  }
  const moved = google.movedPlaceId && google.movedPlaceId !== googlePlaceId ? google.movedPlaceId : null;
  await writeGoogleCheck(admin, { id: placeId, googlePlaceId }, moved ? "moved" : null, moved);

  const { patch, pinned } = keepFilledAndPinned(
    googleBasicsToUpdatePatch({
      basics: google.basics,
      businessStatus: google.businessStatus,
      googlePrimaryType: google.primaryType,
      googleTypes: google.googleTypes,
      now,
    }),
    profile.enrichment_sources,
    new Date(now),
  );

  const priorSync = profile.source_sync && typeof profile.source_sync === "object"
    ? profile.source_sync as Record<string, unknown>
    : {};
  patch.source_sync = {
    ...priorSync,
    lastGoogleUpdateAt: now,
    lastGoogleUpdateVia: opts.via,
  };

  const snapshot = reviewSnapshotFromPatch(patch, googlePlaceId, now);
  // Re-read the stamp so a newer Fast Update that landed during the Google
  // call keeps the place row. The older fetch still records its snapshot.
  const { data: fresh, error: freshErr } = await readPlaces(admin, "source_sync")
    .eq("id", placeId)
    .maybeSingle();
  if (freshErr) return { ok: false, status: 500, error: freshErr.message };
  const writeRow = fastUpdateShouldWrite(lastGoogleUpdateAt(fresh?.source_sync), now);
  if (writeRow) {
    const written = await writePlace(admin, {
      mode: "update",
      id: placeId,
      patch,
    });
    if (!written.ok) return { ok: false, status: 500, error: written.error };
  }

  if (snapshot) {
    const snapErr = await writeReviewObservation(admin, placeId, snapshot);
    if (snapErr) return { ok: false, status: 500, error: snapErr };
  }

  return {
    ok: true,
    updatedAt: now,
    pinned,
    businessStatus: google.businessStatus,
  };
}
