// Shared persist half of the create pipeline (formerly the
// enricher-agent-save-place-data EF — folded in-process per the caller
// doctrine: internal callers survive only as shared code; the HTTP hop no
// longer earned its cost once create-place.ts became the single call site).
//
// Takes the `place` JSON produced by fetchGoogleBasics and writes it as the
// real rows:
//   • places and its 1:1 rows (place_google, place_foursquare,
//     place_enrichment, place_settings), one writePlace insert, landing
//     state='active' and a caller-supplied content_state (create passes
//     'ready'; an unknown value falls back to 'ready').
//
// Idempotent on google_place_id (place_already_exists). Slug is made unique
// against the live catalog. A failed 1:1 write deletes the just-written place
// (writePlace), so a create leaves a whole place or none. Media is NOT handled here.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  PLACE_PROFILE_PATCH_KEYS,
  type PlaceProfilePatch,
  type PlaceRow,
  writePlace,
} from "./place-doc.ts";
import { ensureUniqueSlug, slugify } from "./place-slug.ts";
import { readPlaces } from "./place-read.ts";

const PLACE_PROFILE_INSERT_KEYS = new Set<string>(PLACE_PROFILE_PATCH_KEYS);
const PLACE_PROFILE_INSERT_DROP = new Set([
  "id",
  "created_at",
  "updated_at",
]);

// Create callers (admin, business, consumer) hand over a Google-basics
// envelope plus door stamps. `writePlace` rejects the WHOLE insert on any
// unknown or `undefined` key (MESITA-2741). Keep the door strict; filter
// here so envelope extras cannot empty the catalog after a reset.
function placeProfileInsertPatch(
  rest: Record<string, unknown>,
  names: { google_name: string; name: string },
): PlaceProfilePatch {
  const patch: Record<string, unknown> = {
    google_name: names.google_name,
    name: names.name,
  };
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    if (PLACE_PROFILE_INSERT_DROP.has(key)) continue;
    if (!PLACE_PROFILE_INSERT_KEYS.has(key)) continue;
    patch[key] = value;
  }
  return patch as PlaceProfilePatch;
}

// The place_profiles-shaped profile from fetchGoogleBasics. Required spine:
// google_place_id + google_name (the same fields fetchGoogleBasics guarantees).
// `name` (Google's name, MESITA-6669) is seeded here from google_name; a
// caller-supplied `name` is ignored.
export type PlacePayload = Record<string, unknown> & {
  google_place_id?: string;
  google_name?: string;
};

export type SavedPlace = {
  place_id: string;
  slug: string;
  name: string;
  state: string;
};

export type SavePlaceOutcome =
  | { ok: true; saved: SavedPlace }
  | { ok: false; status: number; body: Record<string, unknown> };

const CONTENT_STATES = new Set(["generating", "ready", "failed"]);

export async function savePlaceData(
  admin: SupabaseClient,
  place: PlacePayload,
  contentState = "ready",
  opts: {
    creationPaymentId?: string;
    /** Create seeds `building` (MESITA-6926): hidden until its first build ends. */
    placeState?: "active" | "building";
  } = {},
): Promise<SavePlaceOutcome> {
  const fail = (status: number, body: Record<string, unknown>): SavePlaceOutcome => ({
    ok: false,
    status,
    body: { ok: false, ...body },
  });

  const googlePlaceId = (place.google_place_id ?? "").toString().trim();
  // Callers send the Google observation, not the display label —
  // fetchGoogleBasics deliberately omits `name` (MESITA-1011). Guarding on
  // `name` here rejected every create for 11 days; guard the key that is
  // actually supplied.
  const googleName = (place.google_name ?? "").toString().trim();
  if (!googlePlaceId) return fail(400, { error: "place.google_place_id is required" });
  if (!googleName) return fail(400, { error: "place.google_name is required" });
  // Slug + response label use the name, which is Google's.
  const name = googleName;
  // decision: Pato (MESITA-468) — Maps URL is part of the native spine; create
  // must never persist a place without it (fetchGoogleBasics always supplies one).
  const mapsUrl = (place.google_maps_url ?? "").toString().trim();
  if (!mapsUrl) return fail(400, { error: "place.google_maps_url is required" });
  const state = CONTENT_STATES.has(contentState) ? contentState : "ready";

  // ── Idempotency: already onboarded? (read the joined view) ──
  const { data: existing, error: existingError } = await readPlaces(admin, "id, slug, name, state")
    .eq("google_place_id", googlePlaceId)
    .maybeSingle();
  // A failed read is not "not onboarded": answer 500 so a paid add retries.
  if (existingError) return fail(500, { error: `place_lookup: ${existingError.message}` });
  if (existing) {
    return fail(409, {
      code: "place_already_exists",
      error: "This place is already on Mesita.",
      existing,
    });
  }

  // ── Unique slug against the live catalog ──
  const slug = await ensureUniqueSlug(admin, slugify(name));

  // ── One insert: the place and its 1:1 rows (MESITA-5494). Caller-supplied
  // id/timestamps are stripped so the DB owns them; the category-label
  // trigger fills category_label from category. ──
  // Names (MESITA-6669): Create seeds BOTH with Google's name. From then on
  // a trigger copies every new google_name into `name`; nobody edits it.
  // decision: whitelist PLACE_PROFILE_PATCH_KEYS (MESITA-2751) — extras and
  // `undefined` drop here so writePlace stays the closed door, not a create 400.
  const placeInsert = placeProfileInsertPatch(place, {
    google_name: googleName,
    name: googleName,
  });
  const placeRes = await writePlace(admin, {
    mode: "insert",
    patch: {
      ...placeInsert,
      slug,
      state: opts.placeState ?? "active",
      content_state: state as PlaceRow["content_state"],
    },
    select: "id, slug, state",
    // A paid add (MESITA-5180): the payment that made this place, in the same
    // insert, so a retried create recognises its own place and never refunds.
    creationPaymentId: opts.creationPaymentId,
  });
  if (!placeRes.ok || !placeRes.row) {
    // A failed create leaves nothing: writePlace deletes a half-written place.
    // Race guard: a concurrent create won the unique index — report as dup.
    if (placeRes.ok === false && placeRes.code === "23505" && /google_place_id/.test(placeRes.error)) {
      const after = await readPlaces(admin, "id, slug, name, state")
        .eq("google_place_id", googlePlaceId)
        .maybeSingle();
      return fail(409, {
        code: "place_already_exists",
        error: "This place is already on Mesita.",
        existing: after.data ?? null,
      });
    }
    if (placeRes.ok === false && placeRes.code === "23505" && /\bslug\b/.test(placeRes.error)) {
      return fail(409, {
        code: "slug_already_taken",
        error: "A place with this URL slug already exists. Try again.",
      });
    }
    // writePlace's own validation refusals carry no database code and stay 400;
    // a database error (or no row back) is transient: 500 so the paid flow
    // retries it instead of refunding.
    const refused = placeRes.ok === false && placeRes.code === undefined && placeRes.error !== "no row";
    return fail(refused ? 400 : 500, {
      error: `place_insert: ${placeRes.ok ? "no row" : placeRes.error}`,
      code: placeRes.ok ? null : placeRes.code ?? null,
    });
  }
  const placeRow = placeRes.row as { id: string; slug: string; state: string };

  return {
    ok: true,
    saved: {
      place_id: placeRow.id,
      slug: placeRow.slug,
      name,
      state: placeRow.state,
    },
  };
}
