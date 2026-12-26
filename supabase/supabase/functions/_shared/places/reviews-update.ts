// Update Reviews for one place (MESITA-3159, Pato: "Update Reviews… updates
// instagram followers number and facebook followers number and pulls 100
// reviews from apify"): the Reviews Sync — Google stars and count, the Apify
// review list, Instagram and Facebook followers (runPlaceSync) — written to
// the place in one write. Business' Reviews Sync
// (admin-place-reviews-reload, source "sync"), admin's
// admin-place-reviews-update and the every-N-views trigger
// (consumer-activity-track) all run this.
//
// A Business profile save that changes the Instagram or Facebook link runs
// it too (saveThenUpdateReviewsOnLinkChange, MESITA-3161).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { foursquareServiceKey, syncFoursquare } from "../enrich/foursquare-places.ts";
import { writePlace } from "./place-doc.ts";
import { runPlaceSync } from "../enrich/place-sync-run.ts";
import { buildVisitingHours } from "../discovery/visiting-hours-build.ts";
import { readPlaces } from "./place-read.ts";
import { isPlaceDeleted } from "./place-state.ts";
import { runInBackground } from "../core/background.ts";
import type { UpdateBody } from "./place-update.ts";

type ReviewsUpdateResult =
  | { ok: true; synced: Awaited<ReturnType<typeof runPlaceSync>> }
  | { ok: false; status: number; error: string };

export async function runReviewsUpdate(admin: SupabaseClient, placeId: string): Promise<ReviewsUpdateResult> {
  const { data, error } = await readPlaces(admin, "id, state, google_place_id, instagram_url, facebook_url", { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "Place not found" };
  const place = data as { state: string | null; google_place_id: string | null; instagram_url: string | null; facebook_url: string | null };
  // A deleted place is never sent to the paid Apify and OpenAI calls below.
  if (isPlaceDeleted(place.state)) return { ok: false, status: 409, error: "Place is deleted: reviews are not updated." };
  let popularTimes: unknown = undefined;
  const synced = await runPlaceSync({
    googlePlaceId: place.google_place_id,
    instagramUrl: place.instagram_url,
    facebookUrl: place.facebook_url,
  }, { onPopularTimes: (h) => { popularTimes = h; } });
  const written = await writePlace(admin, { mode: "update", id: placeId, patch: synced.patch });
  if (!written.ok) return { ok: false, status: 500, error: written.error };
  // A linked place refreshes popularity only. An unlinked place tries one
  // branch match. A failure keeps the previous score and does not fail the
  // Google, Instagram or Facebook update. Fast Update does not come here.
  if (foursquareServiceKey()) await syncFoursquare(admin, placeId);
  // Rush table (MESITA-5287, MESITA-5376): Google's Popular Times from the
  // scrape above, else always an LLM estimate (Pato, 2026-12-01: "when a
  // place has no data yet, try to infer its rush hours"). Never fails the
  // update.
  const visiting = await buildVisitingHours(admin, placeId, { popularTimes: popularTimes ?? null, allowModel: true });
  console.log(`[visiting-hours] ${placeId} source=${visiting}`);
  return { ok: true, synced };
}

/** A place synced less than this long ago is not synced again by a link save. */
const REVIEWS_COOLDOWN_MS = 10 * 60 * 1000;

function syncedRecently(sourceSync: unknown, now = Date.now()): boolean {
  if (!sourceSync || typeof sourceSync !== "object") return false;
  const at = Date.parse(String((sourceSync as Record<string, unknown>).lastSyncedAt ?? ""));
  return Number.isFinite(at) && now - at < REVIEWS_COOLDOWN_MS;
}

/**
 * business-place-update's save, with its link rule around it. A new Instagram
 * or Facebook link runs Update Reviews (Pato, MESITA-3161: "sync is triggered
 * each time someone changes the facebook or instagram link"), after the save
 * answers. Compared with the row before the save: at most once per place in
 * ten minutes (source_sync.lastSyncedAt, which every Update Reviews run
 * writes), and not at all when the row before the save could not be read.
 * `save` is the door's own write; its answer is returned unchanged.
 */
export async function saveThenUpdateReviewsOnLinkChange(
  admin: SupabaseClient,
  placeId: string,
  body: UpdateBody,
  save: () => Promise<Response>,
): Promise<Response> {
  const linkTouched = "instagram_url" in body || "facebook_url" in body;
  const { data: before, error: beforeError } = linkTouched
    ? await readPlaces(admin, "instagram_url, facebook_url, source_sync", { raw: true }).eq("id", placeId).maybeSingle()
    : { data: null, error: null };
  if (beforeError) console.error(`[business-place-update] link pre-read failed, no Update Reviews: ${beforeError.message}`);

  const res = await save();

  const norm = (v: unknown) => (typeof v === "string" ? v.trim() : "") || null;
  const changed = linkTouched && !beforeError && res.ok && !syncedRecently(before?.source_sync) && (
    ("instagram_url" in body && norm(body.instagram_url) !== norm(before?.instagram_url)) ||
    ("facebook_url" in body && norm(body.facebook_url) !== norm(before?.facebook_url))
  );
  if (changed) {
    runInBackground(
      runReviewsUpdate(admin, placeId).then((r) => {
        if (!r.ok) console.error(`[business-place-update] the link change's Update Reviews did not run: ${r.error}`);
      }),
    );
  }
  return res;
}
