// Update Reviews for one place (MESITA-3159, Pato: "Update Reviews… updates
// instagram followers number and facebook followers number and pulls 100
// reviews from apify"): the Reviews Sync — Google stars and count, the Apify
// review list, Instagram and Facebook followers (runPlaceSync) — written to
// the place in one write. Business' Reviews Sync
// (business-web-reload-place-reviews, source "sync"), admin's
// admin-web-update-place-reviews and the every-N-views trigger
// (consumer-web-track-activity) all run this.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { foursquareServiceKey, syncFoursquare } from "./foursquare-places.ts";
import { writePlace } from "./place-doc.ts";
import { runPlaceSync } from "./place-sync-run.ts";
import { buildVisitingHours } from "./visiting-hours-build.ts";
import { loadEnrichmentConfig } from "./enrichment-config.ts";

export type ReviewsUpdateResult =
  | { ok: true; synced: Awaited<ReturnType<typeof runPlaceSync>> }
  | { ok: false; status: number; error: string };

export async function runReviewsUpdate(admin: SupabaseClient, placeId: string): Promise<ReviewsUpdateResult> {
  const { data, error } = await admin
    .from("place_profiles")
    .select("id, google_place_id, instagram_url, facebook_url")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "Place not found" };
  const place = data as { google_place_id: string | null; instagram_url: string | null; facebook_url: string | null };
  let popularTimes: unknown = undefined;
  const synced = await runPlaceSync({
    googlePlaceId: place.google_place_id,
    instagramUrl: place.instagram_url,
    facebookUrl: place.facebook_url,
  }, { onPopularTimes: (h) => { popularTimes = h; } });
  const written = await writePlace(admin, { table: "place_profiles", mode: "update", id: placeId, patch: synced.patch });
  if (!written.ok) return { ok: false, status: 500, error: written.error };
  // A linked place refreshes popularity only. An unlinked place tries one
  // branch match. A failure keeps the previous score and does not fail the
  // Google, Instagram or Facebook update. Fast Update does not come here.
  if (foursquareServiceKey()) await syncFoursquare(admin, placeId);
  // Visiting hours (MESITA-5287): Google's Popular Times from the scrape
  // above, else (only while Deep Update is switched on) one model estimate
  // per run. Never fails the
  // update.
  const allowModel = await loadEnrichmentConfig(admin)
    .then((c) => c.reviewsUpdateEnabled)
    .catch(() => false);
  const visiting = await buildVisitingHours(admin, placeId, { popularTimes: popularTimes ?? null, allowModel });
  console.log(`[visiting-hours] ${placeId} source=${visiting}`);
  return { ok: true, synced };
}
