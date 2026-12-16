// Staff and a place's Google Place ID (MESITA-7107): set the right one by
// hand, and read what Google's ID history says about a place. Behind
// business-place-google-id-set, business-place-get (staff only) and
// admin-place-google-ids-list.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, readJson } from "../core/http.ts";
import { requireAdminRequest } from "../core/request.ts";
import { fetchGoogleBasics } from "../enrich/enrich-google-basics.ts";
import { googlePlacesKeyOrNull, stripPlacesPrefix } from "../integrations/google/google-places.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
import { runGooglePlaceUpdate, TAKEN_ID } from "./admin-google-place-update.ts";
import { changeGoogleId, type GoogleIdProblem } from "./google-ids.ts";
import { readPlaces } from "./place-read.ts";

const SOURCE = "business-place-google-id-set";
const refuse = (status: number, code: string, error: string) => ({ ok: false as const, status, code, error });

/** Google must know the new ID and say it is not closed for good; then the
 *  door changes it and Fast Update reads the place under it. */
async function setGoogleId(admin: SupabaseClient, placeId: string, rawId: string) {
  const { data, error } = await readPlaces(admin, "google_place_id, content_state", { raw: true }).eq("id", placeId).maybeSingle();
  if (error) return refuse(500, "read_failed", error.message);
  if (!data) return refuse(404, "not_found", "Place not found");
  if (data.content_state === "generating") return refuse(409, "enriching", "This place is being rebuilt. Try again when it ends.");
  const key = googlePlacesKeyOrNull();
  if (!key) return refuse(503, "no_key", "Google Places is not configured.");
  const google = await fetchGoogleBasics(rawId, key, { maxPhotos: 0 });
  if (!google.ok) return refuse(google.status, google.code, google.error);
  if (google.businessStatus === "CLOSED_PERMANENTLY") {
    return refuse(409, "google_closed", "Google says that listing is permanently closed.");
  }
  const from = (data.google_place_id as string | null) ?? null;
  const to = google.basics.google_place_id;
  const outcome = await changeGoogleId(admin, { placeId, from, to, source: "staff" });
  if (outcome === "taken") return refuse(409, "google_id_taken", TAKEN_ID);
  if (outcome !== "changed" && outcome !== "same") {
    return refuse(409, "google_id_stale", "This place's Google ID changed meanwhile. Reload and try again.");
  }
  const updated = await runGooglePlaceUpdate(admin, placeId, { via: SOURCE });
  return { ok: true as const, from, to, updated: updated.ok, ...(updated.ok ? {} : { updateError: updated.error }) };
}

/** business-place-google-id-set: super-admin only. */
export async function handleGoogleIdSet(req: Request): Promise<Response> {
  const ctx = await requireAdminRequest(req, "Only Mesita staff can change a Google ID.");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const body = await readJson<{ placeId?: unknown; googlePlaceId?: unknown }>(req);
  if (!body.ok) return body.response;
  const placeId = typeof body.body.placeId === "string" ? body.body.placeId.trim() : "";
  const googlePlaceId = typeof body.body.googlePlaceId === "string" ? stripPlacesPrefix(body.body.googlePlaceId.trim()) : "";
  if (!placeId) return json({ ok: false, code: "invalid", error: "placeId is required" }, 400);
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(googlePlaceId)) {
    return json({ ok: false, code: "invalid", error: "That isn't a Google Place ID." }, 400);
  }
  const result = await setGoogleId(admin, placeId, googlePlaceId);
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: result.ok ? "succeeded" : "failed",
    placeId,
    actorUserId: user.id,
    source: SOURCE,
    detail: result.ok ? { action: "google id", from: result.from, to: result.to } : { action: "google id", asked: googlePlaceId, code: result.code },
  });
  if (!result.ok) return json({ ok: false, code: result.code, error: result.error }, result.status);
  return json(result);
}

type Holder = { id: string; name: string };

/** The Mesita places that have, or had, these Google IDs. */
async function holdersOf(admin: SupabaseClient, ids: string[]): Promise<Map<string, Holder>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await admin.from("place_google_ids").select("google_place_id, places!inner(id, name)").in("google_place_id", ids);
  if (error) throw new Error(`place_google_ids: ${error.message}`);
  return new Map(((data ?? []) as unknown as { google_place_id: string; places: Holder }[]).map((r) => [r.google_place_id, r.places]));
}

export type PlaceGoogleId = {
  /** IDs the place no longer has, newest first. */
  past: { id: string; retired_at: string }[];
  confirmed_at: string | null;
  problem: GoogleIdProblem | null;
  problem_at: string | null;
  /** The ID Google names instead, and the other Mesita place that has it. */
  candidate: string | null;
  held_by: Holder | null;
};

/** The staff box's facts; null when they could not be read. */
export async function readPlaceGoogleId(admin: SupabaseClient, placeId: string): Promise<PlaceGoogleId | null> {
  const [past, check] = await Promise.all([
    admin.from("place_google_ids").select("google_place_id, retired_at").eq("place_id", placeId)
      .not("retired_at", "is", null).order("retired_at", { ascending: false }).limit(20),
    admin.from("place_google_checks").select("confirmed_at, problem, problem_at, candidate_google_place_id").eq("place_id", placeId).maybeSingle(),
  ]);
  const failed = past.error ?? check.error;
  if (failed) {
    console.error("[google-id] read:", placeId, failed.message);
    return null;
  }
  const row = check.data as {
    confirmed_at: string | null;
    problem: GoogleIdProblem | null;
    problem_at: string | null;
    candidate_google_place_id: string | null;
  } | null;
  const candidate = row?.candidate_google_place_id ?? null;
  const holder = candidate ? (await holdersOf(admin, [candidate]).catch(() => new Map<string, Holder>())).get(candidate) ?? null : null;
  return {
    past: ((past.data ?? []) as { google_place_id: string; retired_at: string }[]).map((r) => ({ id: r.google_place_id, retired_at: r.retired_at })),
    confirmed_at: row?.confirmed_at ?? null,
    problem: row?.problem ?? null,
    problem_at: row?.problem_at ?? null,
    candidate,
    held_by: holder && holder.id !== placeId ? holder : null,
  };
}

const LIST_CAP = 100;

/** admin-place-google-ids-list: the places guests see whose Google ID waits for staff, newest first. */
export async function handleGoogleIdsList(req: Request): Promise<Response> {
  const ctx = await requireAdminRequest(req, "Only admins can read this list.");
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  const { data, error } = await admin
    .from("place_google_checks")
    .select("place_id, problem, problem_at, candidate_google_place_id, places!inner(name, status)")
    .not("problem", "is", null)
    .eq("places.status", "active")
    .is("places.closed_at", null)
    .order("problem_at", { ascending: false })
    .limit(LIST_CAP + 1);
  if (error) return json({ ok: false, error: `google_ids: ${error.message}` }, 500);
  const rows = (data ?? []) as unknown as {
    place_id: string;
    problem: GoogleIdProblem;
    problem_at: string;
    candidate_google_place_id: string | null;
    places: { name: string };
  }[];
  const shown = rows.slice(0, LIST_CAP);
  const holders = await holdersOf(admin, shown.flatMap((r) => r.candidate_google_place_id ?? []));
  return json({
    ok: true,
    cap: LIST_CAP,
    more: rows.length > LIST_CAP,
    places: shown.map((r) => ({
      place_id: r.place_id,
      name: r.places.name,
      problem: r.problem,
      problem_at: r.problem_at,
      held_by: (r.candidate_google_place_id && holders.get(r.candidate_google_place_id)) || null,
    })),
  });
}
