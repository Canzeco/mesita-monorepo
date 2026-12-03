// Supabase Edge Function — supabase-edgefunc-sync-foursquare (internal caller)
//
// MESITA-4544: link places to their Foursquare venue, or refresh a linked
// venue's popularity, through the same `syncFoursquare` a create and a deep
// update run (match on name, 150 m and the street number; a linked place
// reads popularity only; a failed read keeps the stored score). Built to
// backfill the places created while the secret was read under the wrong
// name, and reusable for a later refresh. Calls only Foursquare; never
// Google, Firecrawl or a model.
//
// Request: POST { placeId: uuid, dryRun?: bool }  one place, answering
//   { status, trace } (queries, every candidate with its verdict, the pick
//   and who made it, the details read; MESITA-4552)
// or POST { after?: uuid, limit?: 1..60 (default 25), linked?: bool }
//   after   walk place ids greater than this (keyset; send back `next`)
//   linked  false (default): places with no Foursquare link; true: every
//           place (refreshes linked ones)
// Response: { ok, done, next, asked, saved, unmatched, preserved, skipped }
//   `skipped` > 0 means the Foursquare secret is unset.
//
// Naming: actor-origin-verb-noun → supabase · edgefunc · sync · foursquare.
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { runFoursquareSync } from "../_shared/enrich/foursquare-sync-run.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const LIMIT_DEFAULT = 25;
const LIMIT_MAX = 60;

serveJson("supabase-edgefunc-sync-foursquare", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, callerName } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  // One place, with what each step saw (MESITA-4552). `dryRun` writes nothing.
  if (body.placeId !== undefined) {
    if (!isUuid(body.placeId)) return json({ ok: false, code: "bad_request", error: "placeId is a place id" }, 400);
    return await runFoursquareSync({ admin, callerName }, { kind: "one", placeId: body.placeId as string, dryRun: body.dryRun === true });
  }
  const after = body.after === undefined || body.after === null ? null : body.after;
  if (after !== null && !isUuid(after)) {
    return json({ ok: false, code: "bad_request", error: "after is a place id" }, 400);
  }
  const rawLimit = typeof body.limit === "number" && Number.isFinite(body.limit) ? Math.floor(body.limit) : LIMIT_DEFAULT;
  const limit = Math.min(LIMIT_MAX, Math.max(1, rawLimit));
  const linked = body.linked === true;

  return await runFoursquareSync({ admin, callerName }, { kind: "batch", after, limit, linked });
});
