// A place's Google Place IDs (MESITA-7107). places.id is the place; Google's
// ID is a link that Google may change, so every ID a place has had stays in
// place_google_ids and keeps naming that place.
//
// The current ID changes through place_google_id_change only:
//   - Google answered another ID for the one we hold   → changed at once;
//   - Google no longer knows ours, and a search finds exactly one listing
//     with the same name, spot, street number and phone → changed;
//   - anything less sure waits for staff (place_google_checks.problem):
//     gone, moved (the business closed and Google names its new listing) or
//     taken (the new ID is another Mesita place's). Two places are never
//     merged here.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { googleFetch } from "../integrations/google/google-fetch.ts";
import {
  GOOGLE_PLACES_DETAILS_BASE,
  GOOGLE_PLACES_TEXT_SEARCH_URL,
  googleIdGone,
} from "../integrations/google/google-places.ts";
import { readPlaces, type Row } from "./place-read.ts";
import { type ListingFacts, type PlaceFacts, SAME_PLACE_KM, samePlace } from "./same-place.ts";

export type HeldPlace = { id: string; slug: string; name: string; state: string };
type ChangeSource = "google" | "search" | "staff";
export type GoogleIdProblem = "gone" | "moved" | "taken";

const HELD_COLUMNS = "id, slug, name, state";

/**
 * The one reader behind get-or-create (MESITA-2298): the Mesita place that
 * has, or once had, this Google Place ID, or null. A query failure is NOT
 * "not found": it throws, so the caller never creates a duplicate on a 42703.
 */
export async function findPlaceByGooglePlaceId(
  admin: SupabaseClient,
  googlePlaceId: string,
): Promise<HeldPlace | null> {
  const { data, error } = await readPlaces(admin, HELD_COLUMNS).eq("google_place_id", googlePlaceId).maybeSingle();
  if (error) throw new Error(`profiles lookup failed: ${error.message}`);
  if (data) return data as HeldPlace;
  const old = await retiredIds(admin, [googlePlaceId]);
  const placeId = old.get(googlePlaceId);
  if (!placeId) return null;
  const held = await readPlaces(admin, HELD_COLUMNS).eq("id", placeId).maybeSingle();
  if (held.error) throw new Error(`profiles lookup failed: ${held.error.message}`);
  return (held.data as HeldPlace | null) ?? null;
}

/** Which of these IDs are old ones, and whose. Throws when the read fails. */
async function retiredIds(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const { data, error } = await admin
    .from("place_google_ids")
    .select("google_place_id, place_id")
    .in("google_place_id", ids)
    .not("retired_at", "is", null);
  if (error) throw new Error(`place_google_ids: ${error.message}`);
  return new Map(((data ?? []) as { google_place_id: string; place_id: string }[]).map((r) => [r.google_place_id, r.place_id]));
}

type ReadResult<T> = { data: T[] | null; error: { message: string } | null };

/**
 * A list read by Google IDs that also finds a place by an ID it no longer
 * has. `read` runs the caller's own query on one column; a place found by an
 * old ID comes back carrying the ID that was asked, so the caller still joins
 * on it. `T` must select google_place_id and id.
 */
export async function readByGoogleIds<T extends { id: string; google_place_id: string | null }>(
  admin: SupabaseClient,
  ids: string[],
  read: (column: "google_place_id" | "id", values: string[]) => PromiseLike<ReadResult<Row>>,
): Promise<ReadResult<T>> {
  if (ids.length === 0) return { data: [], error: null };
  const [current, old] = await Promise.all([
    read("google_place_id", ids),
    retiredIds(admin, ids).catch((err) => errorMessage(err)),
  ]);
  if (current.error) return { data: null, error: current.error };
  if (typeof old === "string") return { data: null, error: { message: old } };
  const rows = (current.data ?? []) as T[];
  const seen = new Set(rows.map((r) => r.id));
  // Both the old and the new ID asked at once: one row, under the new one.
  const missing = [...old].filter(([, placeId]) => !seen.has(placeId));
  if (missing.length === 0) return { data: rows, error: null };
  const held = await read("id", [...new Set(missing.map(([, placeId]) => placeId))]);
  if (held.error) return { data: null, error: held.error };
  const byId = new Map(((held.data ?? []) as T[]).map((r) => [r.id, r]));
  return {
    data: [
      ...rows,
      ...missing.flatMap(([asked, placeId]) => {
        const row = byId.get(placeId);
        return row ? [{ ...row, google_place_id: asked }] : [];
      }),
    ],
    error: null,
  };
}

// ── Google ─────────────────────────────────────────────────────────────────

type Probe = { status: "ok"; id: string } | { status: "gone" } | { status: "error"; error: string };

/** Ask Google for the ID alone (its free Details read). */
export async function probeGoogleId(googlePlaceId: string, apiKey: string): Promise<Probe> {
  try {
    const r = await googleFetch(`${GOOGLE_PLACES_DETAILS_BASE}/${encodeURIComponent(googlePlaceId)}`, { apiKey, fieldMask: "id" });
    if (!r.ok) {
      const text = await r.text();
      return googleIdGone(r.status, text) ? { status: "gone" } : { status: "error", error: `google ${r.status}` };
    }
    const id = ((await r.json()) as { id?: string }).id?.trim();
    return id ? { status: "ok", id } : { status: "error", error: "google answered no id" };
  } catch (err) {
    return { status: "error", error: errorMessage(err) };
  }
}

/** The one listing that is this place, or null when none or several are. Pure. */
export function onlySameListing(
  place: PlaceFacts,
  candidates: readonly (ListingFacts & { closed?: boolean })[],
): ListingFacts | null {
  const same = candidates.filter((c) => !c.closed && samePlace(place, c).same);
  return same.length === 1 ? same[0] : null;
}

/** Google's listings for this place's name and address, near its point. */
async function searchListings(place: PlaceFacts, apiKey: string): Promise<(ListingFacts & { closed: boolean })[] | { error: string }> {
  try {
    const r = await googleFetch(GOOGLE_PLACES_TEXT_SEARCH_URL, {
      apiKey,
      fieldMask:
        "places.id,places.displayName,places.formattedAddress,places.location,places.internationalPhoneNumber,places.businessStatus",
      body: {
        textQuery: [place.name, place.address].filter(Boolean).join(", "),
        pageSize: 10,
        languageCode: "es-MX",
        locationBias: { circle: { center: { latitude: place.lat, longitude: place.lng }, radius: 500 } },
      },
    });
    if (!r.ok) return { error: `google search ${r.status}` };
    const body = (await r.json()) as {
      places?: {
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude?: number; longitude?: number };
        internationalPhoneNumber?: string;
        businessStatus?: string;
      }[];
    };
    return (body.places ?? []).flatMap((p) =>
      p.id
        ? [{
          id: p.id,
          name: p.displayName?.text ?? "",
          lat: p.location?.latitude ?? null,
          lng: p.location?.longitude ?? null,
          address: p.formattedAddress ?? null,
          phone: p.internationalPhoneNumber ?? null,
          closed: p.businessStatus === "CLOSED_PERMANENTLY",
        }]
        : []
    );
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

// ── The door ───────────────────────────────────────────────────────────────

type Change = "changed" | "same" | "stale" | "taken" | "not_found";

/** place_google_id_change: the old ID stays in the history. Throws on a database error. */
export async function changeGoogleId(
  admin: SupabaseClient,
  args: { placeId: string; from: string | null; to: string; source: ChangeSource },
): Promise<Change> {
  const { data, error } = await admin.rpc("place_google_id_change", {
    p_place_id: args.placeId,
    p_old_id: args.from,
    p_new_id: args.to,
    p_source: args.source,
  });
  if (error) throw new Error(`place_google_id_change: ${error.message}`);
  const outcome = (data as { outcome: Change }).outcome;
  console.log("[google-id]", JSON.stringify({ place: args.placeId, from: args.from, to: args.to, source: args.source, outcome }));
  return outcome;
}

/** Google still knows the current ID: nothing to look at. Best effort. */
export async function confirmGoogleId(admin: SupabaseClient, placeId: string, now = new Date().toISOString()): Promise<void> {
  const { error } = await admin.from("place_google_checks").upsert({
    place_id: placeId,
    confirmed_at: now,
    problem: null,
    problem_at: null,
    candidate_google_place_id: null,
  }, { onConflict: "place_id" });
  if (error) console.error("[google-id] confirm:", placeId, error.message);
}

/** Staff must look at this place's ID. Best effort. */
export async function flagGoogleId(
  admin: SupabaseClient,
  placeId: string,
  problem: GoogleIdProblem,
  candidate: string | null = null,
  now = new Date().toISOString(),
): Promise<void> {
  console.warn("[google-id]", JSON.stringify({ place: placeId, problem, candidate }));
  const { error } = await admin.from("place_google_checks").upsert({
    place_id: placeId,
    problem,
    problem_at: now,
    candidate_google_place_id: candidate,
  }, { onConflict: "place_id" });
  if (error) console.error("[google-id] flag:", placeId, error.message);
}

/** The stored row as the rule's facts; null when it has no name or point. */
export function factsOf(row: Record<string, unknown>): PlaceFacts | null {
  const name = [row.google_name, row.name].find((v): v is string => typeof v === "string" && v.trim() !== "");
  if (!name || typeof row.lat !== "number" || typeof row.lng !== "number") return null;
  return {
    name,
    lat: row.lat,
    lng: row.lng,
    address: typeof row.address === "string" ? row.address : null,
    phone: typeof row.phone === "string" ? row.phone : null,
  };
}

/**
 * Google no longer knows this place's ID: search it again. Answers the new
 * current ID, or null when the place now waits for staff. `error` means Google
 * or the database did not answer: nothing was decided.
 */
export async function findNewGoogleId(
  admin: SupabaseClient,
  place: { id: string; googlePlaceId: string; facts: PlaceFacts | null },
  apiKey: string,
): Promise<{ id: string | null } | { error: string }> {
  let found: ListingFacts | null = null;
  if (place.facts) {
    const listings = await searchListings(place.facts, apiKey);
    if ("error" in listings) return listings;
    found = onlySameListing(place.facts, listings.filter((l) => l.id !== place.googlePlaceId));
  }
  if (!found) {
    await flagGoogleId(admin, place.id, "gone");
    return { id: null };
  }
  try {
    const outcome = await changeGoogleId(admin, { placeId: place.id, from: place.googlePlaceId, to: found.id, source: "search" });
    if (outcome === "changed" || outcome === "same") return { id: found.id };
    // Taken is flagged by the door itself.
    if (outcome === "taken") return { id: null };
    return { error: `google id ${outcome}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/**
 * Before a listing becomes a new place: is it a place Mesita already holds,
 * under an ID Google has since changed? (MESITA-7107) Only a place at the same
 * spot with the same name, number and phone is asked about, and only when
 * Google no longer knows its stored ID, or answers this one for it: two live
 * listings are two places. The held place takes the new ID. Never throws: a
 * failed check lets the add go on as before.
 */
export async function placeHeldUnderOldId(
  admin: SupabaseClient,
  listing: ListingFacts,
  apiKey: string,
): Promise<HeldPlace | null> {
  try {
    if (listing.lat === null || listing.lng === null) return null;
    const dLat = SAME_PLACE_KM / 111;
    const dLng = dLat / Math.max(0.1, Math.cos((listing.lat * Math.PI) / 180));
    const { data, error } = await readPlaces(admin, "id, google_place_id, google_name, name, lat, lng, address, phone")
      .gte("lat", listing.lat - dLat).lte("lat", listing.lat + dLat)
      .gte("lng", listing.lng - dLng).lte("lng", listing.lng + dLng)
      .limit(100);
    if (error) throw new Error(error.message);
    const near = ((data ?? []) as Record<string, unknown>[]).flatMap((row) => {
      const facts = factsOf(row);
      return facts && typeof row.google_place_id === "string" && samePlace(facts, listing).same
        ? [{ id: row.id as string, googlePlaceId: row.google_place_id, facts }]
        : [];
    });
    if (near.length !== 1) return null;
    const held = near[0];
    const probe = await probeGoogleId(held.googlePlaceId, apiKey);
    if (probe.status === "ok" && probe.id === listing.id) {
      await changeGoogleId(admin, { placeId: held.id, from: held.googlePlaceId, to: listing.id, source: "google" });
    } else if (probe.status === "gone") {
      const found = await findNewGoogleId(admin, held, apiKey);
      if ("error" in found || found.id !== listing.id) return null;
    } else {
      return null;
    }
    return await findPlaceByGooglePlaceId(admin, listing.id);
  } catch (err) {
    console.error("[google-id] held check:", listing.id, errorMessage(err));
    return null;
  }
}
