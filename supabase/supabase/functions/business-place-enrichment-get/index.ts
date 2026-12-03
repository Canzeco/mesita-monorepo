// Supabase Edge Function — business-place-enrichment-get (product caller / admin)
//
// Read-only per-place Enricher inspector for the admin console. Given a
// place id, returns `state`: places.content_state and last_enriched_at
// (enriched_at via the profiles view, the one Render write, MESITA-2811). The
// place_research stage row and its SERP Summary went with the retired stage
// path (MESITA-2424).
//
// Internal enricher output — super-admin gated, admin console only. Never
// exposed through a shared business EF.
//
// Local:  supabase functions serve business-place-enrichment-get
// Deploy: supabase functions deploy business-place-enrichment-get

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  json,
  jsonError,
  readJson,
  readPlaceIdAlias,
  serveJson,
} from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readPlaces } from "../_shared/places/place-read.ts";

type Body = { projectId?: string; placeId?: string };

serveJson("business-place-enrichment-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  // `placeId` is the canonical MESITA-26 key; `projectId` is the legacy alias
  // the business console still sends here. readPlaceIdAlias accepts both
  // (placeId wins).
  const placeId = readPlaceIdAlias(bodyRes.body);
  if (!placeId) return jsonError("Missing placeId", 400);

  // The profiles view carries both content_state (places) and enriched_at.
  const placeRes = await readPlaces(admin, "content_state, enriched_at")
    .eq("id", placeId)
    .maybeSingle();
  if (placeRes.error) {
    return jsonError(`places: ${placeRes.error.message}`, 500);
  }

  const state = {
    content_state: (placeRes.data?.content_state ?? null) as string | null,
    // Enriched is enriched_at: Render's write stamps it.
    last_enriched_at: (placeRes.data?.enriched_at ?? null) as string | null,
  };

  return json({ ok: true, state });
});
