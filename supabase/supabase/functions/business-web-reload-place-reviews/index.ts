// Supabase Edge Function — business-web-reload-place-reviews (MESITA-2189)
//
// One source, one click. Calls the shared verifier and writes that
// source's found flag and numbers. Does not touch enriched_at, photos, or google_reviews. Keeps no fetch of its own.
//
//   instagram       saved instagram_url → follower count
//   facebook        saved facebook_url  → follower count
//   google          google_place_id     → Places rating + userRatingCount
//   google_reviews  google_place_id     → the individual review list
//
// Stars and the list are separate clicks. The star click does not write
// google_reviews. The list click does not write the star average or the count.
//
// A technical failure is not found: the flag is false and the numbers
// are nulled. The reason stays in the verifier's log. No link is 400
// and writes nothing. A failed list scrape writes nothing.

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

serveJson("business-web-reload-place-reviews", async (req) => {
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
