// One review source reloaded by one click (admin-place-reviews-reload,
// MESITA-2189; moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { writePlace } from "./place-doc.ts";
import {
  reviewSourcePatch,
  verifyFacebook,
  verifyGoogle,
  verifyInstagram,
  type ReviewVerify,
} from "../enrich/review-sources.ts";
import { mergeReviewFoundFlags, reviewFoundFromRow } from "../enrich/review-found.ts";
import { loadGoogleReviewList } from "../enrich/place-sync-run.ts";
import { runReviewsUpdate } from "./reviews-update.ts";
import { anonymousReviews } from "./anonymous-reviews.ts";
import { readPlaces } from "./place-read.ts";

export type SourceName = "google" | "google_reviews" | "instagram" | "facebook" | "sync";

type PlaceRow = {
  id: string;
  google_place_id: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  google_stars_overall: number | null;
  google_review_count: number | null;
  instagram_followers_count: number | null;
  facebook_followers: number | null;
  google_found: boolean;
  instagram_found: boolean;
  facebook_found: boolean;
};

/** Reloads one source of one place and answers the new numbers and found flags. */
export async function reloadPlaceReviews(admin: SupabaseClient, placeId: string, source: SourceName): Promise<Response> {
  const { data, error } = await readPlaces(admin, "id, google_place_id, instagram_url, facebook_url, google_stars_overall, google_review_count, instagram_followers_count, facebook_followers, google_found, instagram_found, facebook_found", { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  if (error) return json({ ok: false, error: error.message }, 500);
  if (!data) return json({ ok: false, error: "Place not found" }, 404);
  const place = data as PlaceRow;

  if (source === "sync") {
    // Update Reviews (MESITA-3159): one body with admin and the view trigger.
    const updated = await runReviewsUpdate(admin, placeId);
    if (!updated.ok) return json({ ok: false, error: updated.error }, updated.status);
    const { synced } = updated;
    return json({
      ok: true,
      source: "sync",
      lastSyncedAt: synced.lastSyncedAt,
      sources: synced.sources.map((row) => ({
        source: row.source,
        status: row.status,
        error: row.error,
      })),
      google_stars_overall: numberOr(synced.patch.google_stars_overall, place.google_stars_overall),
      google_review_count: numberOr(synced.patch.google_review_count, place.google_review_count),
      instagram_followers_count: numberOr(synced.patch.instagram_followers_count, place.instagram_followers_count),
      facebook_followers: numberOr(synced.patch.facebook_followers, place.facebook_followers),
      // Anonymous, as business-place-get answers them (MESITA-3145).
      google_reviews: synced.patch.google_reviews === undefined ? undefined : anonymousReviews(synced.patch.google_reviews),
      source_sync: synced.patch.source_sync,
    });
  }

  const linkError = unlinked(source, place);
  if (linkError) return json({ ok: false, code: "unlinked", error: linkError }, 400);

  if (source === "google_reviews") {
    const listed = await loadGoogleReviewList(place.google_place_id ?? "");
    if (!listed.ok) {
      return listed.reason === "unconfigured"
        ? json({ ok: false, error: "Apify is not configured" }, 500)
        : json({ ok: false, error: "Google reviews could not be loaded" }, 502);
    }
    const written = await writePlace(admin, {
      mode: "update",
      id: placeId,
      patch: { google_reviews: listed.list },
    });
    if (!written.ok) return json({ ok: false, error: written.error }, 500);
    return json({
      ok: true,
      source,
      ...numbers(place),
      google_reviews: anonymousReviews(listed.list ?? []),
    });
  }

  const result = await verifySource(source, place);
  // A failed check says nothing about the profile: keep the stored numbers and
  // flag, and say the reload did not run (only a real miss stores false/nulls).
  if (result.technical) {
    return json({ ok: false, error: `${sourceLabel(source)} could not be checked: ${result.reason ?? "no answer"}` }, 502);
  }
  const patch = reviewSourcePatch({ source, result });
  const written = await writePlace(admin, {
    mode: "update",
    id: placeId,
    patch,
  });
  if (!written.ok) return json({ ok: false, error: written.error }, 500);

  return json({
    ok: true,
    source,
    google_stars_overall: numberOr(patch.google_stars_overall, place.google_stars_overall),
    google_review_count: numberOr(patch.google_review_count, place.google_review_count),
    instagram_followers_count: numberOr(patch.instagram_followers_count, place.instagram_followers_count),
    facebook_followers: numberOr(patch.facebook_followers, place.facebook_followers),
    ...mergeReviewFoundFlags(reviewFoundFromRow(place), patch),
  });
}

function sourceLabel(source: SourceName): string {
  return source === "instagram" ? "Instagram" : source === "facebook" ? "Facebook" : "Google";
}

function numberOr(next: unknown, prev: number | null): number | null {
  if (next === null) return null;
  return typeof next === "number" ? next : prev;
}

function unlinked(source: SourceName, place: PlaceRow): string | null {
  if (source === "instagram" && !place.instagram_url?.trim()) {
    return "Add an Instagram link on Profile";
  }
  if (source === "facebook" && !place.facebook_url?.trim()) {
    return "Add a Facebook link on Profile";
  }
  if ((source === "google" || source === "google_reviews") && !place.google_place_id?.trim()) {
    return "This place has no Google place id";
  }
  return null;
}

function verifySource(source: Exclude<SourceName, "google_reviews">, place: PlaceRow): Promise<ReviewVerify> {
  if (source === "instagram") return verifyInstagram(place.instagram_url);
  if (source === "facebook") return verifyFacebook(place.facebook_url);
  return verifyGoogle(place.google_place_id);
}

function numbers(place: PlaceRow) {
  return {
    google_stars_overall: place.google_stars_overall,
    google_review_count: place.google_review_count,
    instagram_followers_count: place.instagram_followers_count,
    facebook_followers: place.facebook_followers,
    ...reviewFoundFromRow(place),
  };
}
