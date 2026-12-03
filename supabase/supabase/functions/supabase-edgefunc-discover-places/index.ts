// Supabase Edge Function — supabase-edgefunc-discover-places (internal caller)
//
// Part of the Enricher namespace (place intelligence + encyclopaedia).
// Runs many Google Places Text Search queries in one batch and returns
// the union of Place IDs across all of them. Optional `placeIds` resolve
// via Place Details (Text Search cannot). Paginates each query up to
// the API max (3 pages × 20 = 60 results) and runs queries with bounded
// concurrency so a 50-query batch completes well inside the EF timeout.
//
// Quality floors and types come from Discovery › Map
// (`app_config.discovery_config.map`). A request body must not carry its own
// minRating / minUserRatingCount — those were a second authoring surface
// on Multiple Places and are ignored if sent. Applied EF-side after the
// Google fetch (Text Search has no review-count filter); filtering here
// also lets us report per-query rawCount so the UI can say "12 found ·
// 4 shown". Named Place IDs use the SAME gate after Place Details — one
// ineligible ID is that query's error, never a batch abort. rating +
// userRatingCount stay in the Text Search Pro SKU.
//
// Returned places are enriched with Mesita-side existence + timestamps so
// the product caller can render "already on Mesita" badges without a
// second round-trip.
//
// Auth: internal caller — verify_jwt = true, so the gateway verifies the
// service_role JWT signature; requireInternalRequest then checks role=service_role.
//
// Deploy: supabase functions deploy supabase-edgefunc-discover-places


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { readGooglePlacesKey } from "../_shared/integrations/google/google-places.ts";
import { loadDiscoveryConfig } from "../_shared/discovery/discovery-config.ts";
import { discoverPlaces, MAX_QUERIES_PER_BATCH } from "../_shared/discovery/discover-places.ts";

type RequestBody = {
  queries?: string[];
  placeIds?: string[];
  regionCode?: string;
  maxResultsPerQuery?: number;
};

const distinct = (xs: unknown[] | undefined, minLength: number) =>
  Array.from(new Set((xs ?? []).map((q) => (typeof q === "string" ? q.trim() : "")).filter((q) => q.length >= minLength)));

serveJson("supabase-edgefunc-discover-places", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, callerName } = ctx;

  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return keyRes.response;

  const map = (await loadDiscoveryConfig(admin)).map;

  const bodyRes = await readJson<RequestBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const queries = distinct(body.queries, 1);
  const placeIds = distinct(body.placeIds, 18);
  if (queries.length === 0 && placeIds.length === 0) {
    return json({ ok: false, error: "queries or placeIds: empty" }, 400);
  }
  if (queries.length + placeIds.length > MAX_QUERIES_PER_BATCH) {
    return json({
      ok: false,
      error: `queries + placeIds: max ${MAX_QUERIES_PER_BATCH} per batch (got ${queries.length + placeIds.length})`,
    }, 400);
  }

  return await discoverPlaces(
    { admin, apiKey: keyRes.key, map, callerName },
    { queries, placeIds, regionCode: body.regionCode, maxResultsPerQuery: body.maxResultsPerQuery },
  );
});
