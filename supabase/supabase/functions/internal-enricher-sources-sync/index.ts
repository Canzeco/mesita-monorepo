// Supabase Edge Function — internal-enricher-sources-sync
//
// The same Sync the Reviews button persists, returned to Render and not
// written. Render folds the patch into the draft and commits once.
//
// Body: { googlePlaceId?, instagramUrl?, facebookUrl?, skipGoogleSummary?: true }
// Response: { ok: true, lastSyncedAt, sources: [{ source, status, error }], patch }
// Auth: verify_jwt = false + requireEnrichWriteRequest: `Authorization: Bearer
// <ENRICH_WRITE_KEY>` (500 when the key is unset, 401 on a mismatch).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireEnrichWriteRequest } from "../_shared/core/request.ts";
import { runPlaceSync } from "../_shared/enrich/place-sync-run.ts";
import { nonBlank } from "../_shared/core/input.ts";

type Body = {
  googlePlaceId?: unknown;
  instagramUrl?: unknown;
  facebookUrl?: unknown;
  /** Enrich already read the rating and count from Details. */
  skipGoogleSummary?: unknown;
};

serveJson("internal-enricher-sources-sync", async (req) => {
  const ctx = requireEnrichWriteRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const synced = await runPlaceSync({
    googlePlaceId: nonBlank(bodyRes.body.googlePlaceId),
    instagramUrl: nonBlank(bodyRes.body.instagramUrl),
    facebookUrl: nonBlank(bodyRes.body.facebookUrl),
  }, { skipGoogleSummary: bodyRes.body.skipGoogleSummary === true });
  return json({
    ok: true,
    lastSyncedAt: synced.lastSyncedAt,
    sources: synced.sources.map((row) => ({
      source: row.source,
      status: row.status,
      error: row.error,
    })),
    patch: synced.patch,
  });
});
