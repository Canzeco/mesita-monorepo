// Google Search's batch, for internal-places-discover: Text Search
// queries and named Place IDs judged by Discovery › Map, deduped, and marked
// with Mesita existence (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { parseCldrRegionCode } from "./sourcing.ts";
import type { MapConfig } from "./discovery-map-config.ts";
import { evaluatePlaceForMap } from "./map-engine.ts";
import {
  fetchPlaceLiteById,
  MAX_RESULTS_PER_QUERY,
  searchTextWithPagination,
  type PlaceLite,
} from "./discover-places-search.ts";
import { readPlaces } from "../places/place-read.ts";
import { readByGoogleIds } from "../places/google-ids.ts";

// Batch cap. With concurrency 10 and ~3 pages × ~500ms per query, 200
// queries land in roughly 30 seconds — comfortably inside the EF timeout
// while still meaningful for an operator pasting a large list of
// "cuisine × city" combinations.
export const MAX_QUERIES_PER_BATCH = 200;
const CONCURRENCY = 10;

type QueryResult = {
  query: string;
  places: PlaceLite[];
  // Total places Google returned for this query, before quality filters.
  // places.length ≤ rawCount; the gap is what the filters removed.
  rawCount: number;
  truncated: boolean;
  error: string | null;
};

export async function discoverPlaces(
  ctx: { admin: SupabaseClient; apiKey: string; map: MapConfig; callerName: string },
  input: { queries: string[]; placeIds: string[]; regionCode?: string; maxResultsPerQuery?: number },
): Promise<Response> {
  const { admin, apiKey, map, callerName } = ctx;
  const { queries, placeIds } = input;
  const regionCode = parseCldrRegionCode(input.regionCode);
  const maxResults = Math.min(
    MAX_RESULTS_PER_QUERY,
    Math.max(1, input.maxResultsPerQuery ?? MAX_RESULTS_PER_QUERY),
  );

  // SoT: Discovery › Map. 0 = off.
  const minRating = map.minRating;
  const minUserRatingCount = map.minReviews;

  // --- Run text queries + Place ID lookups with bounded concurrency ---
  const results = new Array<QueryResult>(queries.length + placeIds.length);
  let cursor = 0;
  const textWorker = async () => {
    while (true) {
      const i = cursor++;
      if (i >= queries.length) return;
      const q = queries[i];
      try {
        const fetched = await searchTextWithPagination(
          q,
          maxResults,
          apiKey,
          regionCode,
        );
        const places = fetched.filter((p) =>
          passesMapFilter(p, map),
        );
        results[i] = {
          query: q,
          places,
          rawCount: fetched.length,
          truncated: fetched.length >= maxResults,
          error: null,
        };
      } catch (err) {
        results[i] = {
          query: q,
          places: [],
          rawCount: 0,
          truncated: false,
          error: errorMessage(err),
        };
      }
    }
  };
  if (queries.length > 0) {
    await Promise.all(
      Array.from(
        { length: Math.min(CONCURRENCY, queries.length) },
        () => textWorker(),
      ),
    );
  }

  // Explicit Place IDs use Place Details, then the same Map
  // gate as text hits. One ineligible or missing ID fails that slot
  // only — the operator still gets the rest of the batch.
  let idCursor = 0;
  const idWorker = async () => {
    while (true) {
      const j = idCursor++;
      if (j >= placeIds.length) return;
      const id = placeIds[j];
      const slot = queries.length + j;
      try {
        const place = await fetchPlaceLiteById(id, apiKey);
        const verdict = evaluatePlaceForMap(map, {
          primaryType: place.primaryType,
          rating: place.rating,
          reviewCount: place.userRatingCount,
        });
        results[slot] = {
          query: id,
          places: verdict.eligible ? [place] : [],
          rawCount: 1,
          truncated: false,
          error: verdict.eligible ? null : verdict.reason,
        };
      } catch (err) {
        results[slot] = {
          query: id,
          places: [],
          rawCount: 0,
          truncated: false,
          error: errorMessage(err),
        };
      }
    }
  };
  if (placeIds.length > 0) {
    await Promise.all(
      Array.from(
        { length: Math.min(CONCURRENCY, placeIds.length) },
        () => idWorker(),
      ),
    );
  }

  // --- Dedupe ---
  const seen = new Set<string>();
  const uniquePlaces: PlaceLite[] = [];
  for (const r of results) {
    for (const p of r.places) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        uniquePlaces.push(p);
      }
    }
  }

  // --- Enrich with Mesita existence + timestamps ---
  let mesitaLookupError: string | null = null;
  let mesitaMatchCount = 0;
  if (uniquePlaces.length > 0) {
    try {
      const ids = uniquePlaces.map((p) => p.id);
      // The ids ride the URL, so they are read ID_CHUNK at a time, in parallel.
      const reads = await Promise.all(
        chunked(ids, ID_CHUNK).map((some) =>
          readByGoogleIds<{ id: string; google_place_id: string | null; created_at: string; updated_at: string }>(
            admin,
            some,
            (column, values) => readPlaces(admin, "id, google_place_id, created_at, updated_at").in(column, values),
          )
        ),
      );
      const failed = reads.find((r) => r.error);
      if (failed?.error) {
        mesitaLookupError = `Mesita lookup failed: ${failed.error.message}`;
      } else {
        const byId = new Map<string, { created_at: string; updated_at: string }>();
        for (const row of reads.flatMap((r) => r.data ?? [])) {
          if (row.google_place_id) {
            byId.set(row.google_place_id, {
              created_at: row.created_at,
              updated_at: row.updated_at,
            });
          }
        }
        const applyEnrichment = (p: PlaceLite) => {
          const hit = byId.get(p.id);
          if (!hit) return;
          p.existsInMesita = true;
          p.createdAt = hit.created_at;
          p.updatedAt = hit.updated_at;
        };
        for (const p of uniquePlaces) applyEnrichment(p);
        for (const r of results) for (const p of r.places) applyEnrichment(p);
        mesitaMatchCount = byId.size;
      }
    } catch (err) {
      mesitaLookupError = `Mesita lookup threw: ${errorMessage(err)}`;
    }
  }

  // How many places the quality filters removed, summed across queries
  // (pre-dedupe — this is a "signal-to-noise" tally for the operator, not
  // a unique count).
  const rawTotal = results.reduce((n, r) => n + r.rawCount, 0);
  const keptTotal = results.reduce((n, r) => n + r.places.length, 0);
  const filteredOutCount = rawTotal - keptTotal;

  return json({
    ok: true,
    queries: results,
    uniquePlaces,
    uniqueCount: uniquePlaces.length,
    regionCode,
    maxResultsPerQuery: maxResults,
    minRating,
    minUserRatingCount,
    filteredOutCount,
    mesitaMatchCount,
    mesitaLookupError,
    caller: callerName,
  });
}

// A place passes when it clears Discovery › Map (types + floors).
function passesMapFilter(p: PlaceLite, map: MapConfig): boolean {
  return evaluatePlaceForMap(map, {
    primaryType: p.primaryType,
    rating: p.rating,
    reviewCount: p.userRatingCount,
  }).eligible;
}
