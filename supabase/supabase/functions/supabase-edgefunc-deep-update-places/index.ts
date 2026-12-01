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
// Response: { ok, done, next, asked, updated, failed, rush: {google, model,
//   none}, errors }
//
// Naming: actor-origin-verb-noun → supabase · edgefunc · deep-update · places.
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/http.ts";
import { requireInternalRequest } from "../_shared/request.ts";
import { runReviewsUpdate } from "../_shared/reviews-update.ts";
import { buildVisitingHours } from "../_shared/visiting-hours-build.ts";
import { isUuid } from "../_shared/place-id.ts";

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
  const limit = Math.min(LIMIT_MAX, Math.max(1, rawLimit));
  const rushOnly = body.rushOnly === true;

  let q = admin.from("place_profiles").select("id").order("id", { ascending: true }).limit(limit);
  if (after !== null) q = q.gt("id", after as string);
  const { data, error } = await q;
  if (error) return json({ ok: false, code: "read_failed", error: "place read failed" }, 502);
  const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);

  // All at once: each is one Apify run (~30–90 s), well inside the wall clock.
  const results = await Promise.all(ids.map(async (id) => {
    try {
      if (rushOnly) {
        const built = await buildVisitingHours(admin, id, { fetchGoogle: true, allowModel: true });
        return built === "failed" ? { id, ok: false as const, error: "rush table build failed" } : { id, ok: true as const };
      }
      const r = await runReviewsUpdate(admin, id);
      return r.ok ? { id, ok: true as const } : { id, ok: false as const, error: r.error };
    } catch (e) {
      return { id, ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }));

  const { data: after_rows } = ids.length > 0
    ? await admin.from("place_profiles").select("id, visiting_hours").in("id", ids)
    : { data: [] };
  const rush = { google: 0, model: 0, none: 0 };
  for (const row of (after_rows ?? []) as Array<{ visiting_hours: { source?: string } | null }>) {
    const s = row.visiting_hours?.source;
    if (s === "google" || s === "model") rush[s]++;
    else rush.none++;
  }
  const failed = results.filter((r) => !r.ok);
  const next = ids.length > 0 ? ids[ids.length - 1] : null;
  const done = ids.length < limit;
  console.log(JSON.stringify({ fn: "supabase-edgefunc-deep-update-places", event: "batch", callerName, after, asked: ids.length, failed: failed.length, rush, done }));
  return json({
    ok: true,
    done,
    next,
    asked: ids.length,
    updated: ids.length - failed.length,
    failed: failed.length,
    rush,
    errors: failed.map((f) => ({ id: f.id, error: (f as { error: string }).error })),
  });
});
