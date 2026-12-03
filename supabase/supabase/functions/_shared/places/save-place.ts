// Shared persist half of the create pipeline (formerly the
// enricher-agent-save-place-data EF — folded in-process per the caller
// doctrine: internal callers survive only as shared code; the HTTP hop no
// longer earned its cost once create-place.ts became the single call site).
//
// Takes the `place` JSON produced by fetchGoogleBasics and writes it as the
// real rows:
//   • place_profiles   — the profile (Google identity, geo, channels, signals, photos)
//   • places — the owned Mesita entity (shared PK with the place), landing
//     state='active' and a caller-supplied content_state (the async create
//     path passes 'generating').
//
// Idempotent on google_place_id (place_already_exists). Slug is made unique
// against the live catalog. Inserts are sequenced place_profiles→places (shared id);
// a places failure compensates by deleting the just-written place so we
// never leave an orphan profile. Media is NOT handled here.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  PLACE_PROFILE_PATCH_KEYS,
  type PlaceProfilePatch,
  type PlaceRow,
  writePlace,
} from "./place-doc.ts";
import { ensureUniqueSlug, slugify } from "./place-slug.ts";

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
// `name` (the Mesita name, MESITA-2828) is seeded here from google_name; a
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
  opts: { creationPaymentId?: string } = {},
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
  // Slug + response label use the Mesita name (same string as google on create).
  const name = googleName;
  // decision: Pato (MESITA-468) — Maps URL is part of the native spine; create
  // must never persist a place without it (fetchGoogleBasics always supplies one).
  const mapsUrl = (place.google_maps_url ?? "").toString().trim();
  if (!mapsUrl) return fail(400, { error: "place.google_maps_url is required" });
  const state = CONTENT_STATES.has(contentState) ? contentState : "ready";

  // ── Idempotency: already onboarded? (read the joined view) ──
  const { data: existing } = await admin
    .from("profiles")
    .select("id, slug, name, state")
    .eq("google_place_id", googlePlaceId)
    .maybeSingle();
  if (existing) {
    return fail(409, {
      code: "place_already_exists",
      error: "This place is already on Mesita.",
      existing,
    });
  }

  // ── Unique slug against the live catalog ──
  const slug = await ensureUniqueSlug(admin, slugify(name));

  // ── 1) place_profiles (profile). Strip caller-supplied id/timestamps so the DB owns
  // them; the category-label trigger fills category_label from category. ──
  // Names (MESITA-2828): Create seeds BOTH — google_name is Google's own
  // label (refreshed by Google, Search's alias) and `name` is the Mesita name
  // the guest sees (the Description step refines it through the name door,
  // the operator edits it).
  // decision: whitelist PLACE_PROFILE_PATCH_KEYS (MESITA-2751) — extras and
  // `undefined` drop here so writePlace stays the closed door, not a create 400.
  const placeInsert = placeProfileInsertPatch(place, {
    google_name: googleName,
    name: googleName,
  });
  const profileRes = await writePlace(admin, {
    table: "place_profiles",
    mode: "insert",
    patch: placeInsert,
    select: "id",
  });
  if (!profileRes.ok || !profileRes.row) {
    // Race guard: a concurrent create won the unique index — report as dup.
    if (profileRes.ok === false && profileRes.code === "23505" && /google_place_id/.test(profileRes.error)) {
      const after = await admin
        .from("profiles")
        .select("id, slug, name, state")
        .eq("google_place_id", googlePlaceId)
        .maybeSingle();
      return fail(409, {
        code: "place_already_exists",
        error: "This place is already on Mesita.",
        existing: after.data ?? null,
      });
    }
    return fail(400, {
      error: `profile_insert: ${profileRes.ok ? "no row" : profileRes.error}`,
      code: profileRes.ok ? null : profileRes.code ?? null,
    });
  }
  const profileRow = profileRes.row as { id: string };

  // ── 2) places (entity, shared PK). content_state is caller-supplied. ──
  const placeRes = await writePlace(admin, {
    table: "places",
    mode: "insert",
    id: profileRow.id,
    patch: {
      slug,
      state: "active",
      content_state: state as PlaceRow["content_state"],
    },
    select: "id, slug, state",
    // A paid add (MESITA-5180): the payment that made this place, in the same
    // insert, so a retried create recognises its own place and never refunds.
    creationPaymentId: opts.creationPaymentId,
  });
  if (!placeRes.ok || !placeRes.row) {
    // Compensate: drop the orphan place so a failed create leaves nothing.
    await writePlace(admin, { table: "place_profiles", mode: "delete", id: profileRow.id });
    if (
      placeRes.ok === false && placeRes.code === "23505" && /\bslug\b/.test(placeRes.error)
    ) {
      return fail(409, {
        code: "slug_already_taken",
        error: "A place with this URL slug already exists. Try again.",
      });
    }
    return fail(400, {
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
