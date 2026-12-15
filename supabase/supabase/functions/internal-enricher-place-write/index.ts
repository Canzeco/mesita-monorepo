// Supabase Edge Function — internal-enricher-place-write
//
// The one writer Render calls. Render is the agent and does not hold a
// database key. This function writes the finished profile and
// content_state = ready through writePlace (places and its 1:1 tables).
// google_found (place_google), instagram_found and facebook_found
// (place_enrichment) are peeled off and written in a second writePlace
// after it. A body that is not a
// finished enrichment is refused and no row changes. A stop is the other
// accepted body: the task sends it when the run fails, before it exits,
// and enriching turns off; a closed stop also records Google's
// CLOSED_PERMANENTLY (the liveness halt).
//
// Around the commit (MESITA-2420): a field a person pinned is withheld, so
// an Enrich writes around a correction instead of over it; and each
// step the run bought is stamped from what landed (_shared/enrich/steps.ts). What the run
// spent, per step, is stored as one place_enrichment_runs row (_shared/enrich/run-cost.ts).
//
// Auth: verify_jwt = false + requireEnrichWriteRequest: `Authorization: Bearer
// <ENRICH_WRITE_KEY>` (500 when the key is unset, 401 on a mismatch).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireEnrichWriteRequest } from "../_shared/core/request.ts";
import { writeEnrichment } from "../_shared/enrich/enrich-write.ts";

serveJson("internal-enricher-place-write", async (req) => {
  const ctx = requireEnrichWriteRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<unknown>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await writeEnrichment(ctx, bodyRes.body);
});
