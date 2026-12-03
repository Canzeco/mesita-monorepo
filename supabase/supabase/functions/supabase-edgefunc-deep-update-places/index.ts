// Supabase Edge Function — supabase-edgefunc-deep-update-places (internal caller)
//
// MESITA-5369 (Pato, 2026-12-01: "run deep update on all places … just run
// it here via the chat"): Deep Update on a batch of places, the same
// runReviewsUpdate Manage Multiple's Deep Update box and the every-N-views
// trigger run (Google stars and reviews, Instagram and Facebook followers,
// Foursquare, and the Rush table from Google Popular Times or the AI
// estimate). Paid: one Apify Google Maps run per place.
//
// Request: POST { after?: uuid, limit?: 1..8 (default 4), rushOnly?: bool }
//   after     walk place ids greater than this (keyset; send back `next`)
//   rushOnly  rebuild only the Rush table: one Google run with no reviews
//             and no images, else the AI estimate (MESITA-5370)
//   measure   "google" | "model": time ONE method's Rush build per place and
//             write nothing (MESITA-5377). Answers { ok, measure, wallMs,
//             places: [{ id, ms, built }] }; limit up to 10.
// Response: { ok, done, next, asked, updated, failed, rush: {google, model,
//   none}, errors }
//
// Naming: actor-origin-verb-noun → supabase · edgefunc · deep-update · places.
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { runDeepUpdateBatch } from "../_shared/places/deep-update-batch.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const LIMIT_DEFAULT = 4;
const LIMIT_MAX = 8;

serveJson("supabase-edgefunc-deep-update-places", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, callerName } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const after = body.after === undefined || body.after === null ? null : body.after;
  if (after !== null && !isUuid(after)) {
    return json({ ok: false, code: "bad_request", error: "after is a place id" }, 400);
  }
  const rawLimit = typeof body.limit === "number" && Number.isFinite(body.limit) ? Math.floor(body.limit) : LIMIT_DEFAULT;
  const measure = body.measure === "google" || body.measure === "model" ? body.measure : null;
  const limit = Math.min(measure ? 10 : LIMIT_MAX, Math.max(1, rawLimit));
  const rushOnly = body.rushOnly === true;

  return await runDeepUpdateBatch({ admin, callerName }, { after, limit, measure, rushOnly });
});
