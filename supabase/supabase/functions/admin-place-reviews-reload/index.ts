// Supabase Edge Function — admin-place-reviews-reload (MESITA-2189)
//
// One source, one click. The shared verifier (reloadPlaceReviews) runs the
// source and writes its found flag and numbers. Keeps no fetch of its own.
//
//   instagram       saved instagram_url → follower count and instagram_found
//   facebook        saved facebook_url  → follower count and facebook_found
//   google          google_place_id     → Places rating + userRatingCount
//                                         and google_found
//   google_reviews  google_place_id     → the individual review list
//                                         (google_reviews only)
//   sync            Update Reviews (runReviewsUpdate, the same body as
//                   admin-place-reviews-update): Google stars and count, the
//                   Apify review list, Instagram and Facebook followers, the
//                   Foursquare score and the rush table, in one write
//
// Stars and the list are separate clicks. The star click does not write
// google_reviews. The list click does not write the star average or the
// count. Only sync writes both. None of them touches enriched_at or photos.
//
// A technical failure of a single source is not found: the flag is false and
// the numbers are nulled. The reason stays in the verifier's log. No link is
// 400 and writes nothing. A failed list scrape writes nothing.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  json,
  readJson,
  readPlaceIdAlias,
  serveJson,
} from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { reloadPlaceReviews, type SourceName } from "../_shared/places/reviews-reload.ts";

const SOURCES = new Set(["google", "google_reviews", "instagram", "facebook", "sync"]);

type Body = { placeId?: string; projectId?: string; source?: string };

serveJson("admin-place-reviews-reload", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can reload reviews.");
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = readPlaceIdAlias(bodyRes.body);
  if (!placeId) return json({ ok: false, error: "Missing placeId" }, 400);
  const source = (bodyRes.body.source ?? "").toString().trim() as SourceName;
  if (!SOURCES.has(source)) {
    return json({ ok: false, error: "source must be sync, google, google_reviews, instagram, or facebook" }, 400);
  }

  return await reloadPlaceReviews(admin, placeId, source);
});
