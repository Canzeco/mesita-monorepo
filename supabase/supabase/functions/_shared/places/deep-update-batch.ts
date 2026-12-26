// Deep Update on a batch of places, for internal-places-deep-update:
// runReviewsUpdate or the Rush table alone per place, or a timing-only measure
// of one Rush method (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { runReviewsUpdate } from "./reviews-update.ts";
import { buildVisitingHours, modelShares } from "../discovery/visiting-hours-build.ts";
import { gatherGoogleMaps } from "../enrich/enrich-google.ts";
import { sharesFromGoogle } from "../discovery/visiting-hours.ts";
import { readPlaces } from "./place-read.ts";

export async function runDeepUpdateBatch(
  ctx: { admin: SupabaseClient; callerName: string },
  input: { after: unknown; limit: number; measure: "google" | "model" | null; rushOnly: boolean },
): Promise<Response> {
  const { admin, callerName } = ctx;
  const { after, limit, measure, rushOnly } = input;

  let q = readPlaces(admin, "id", { raw: true }).order("id", { ascending: true }).limit(limit);
  if (after !== null) q = q.gt("id", after as string);
  const { data, error } = await q;
  if (error) return json({ ok: false, code: "read_failed", error: "place read failed" }, 502);
  const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);

  if (measure) {
    const { data: rows, error: rowsError } = await readPlaces(admin, "id, google_place_id, name, category, family_keys, description, city, price_level, hours", { raw: true })
      .in("id", ids);
    if (rowsError) return json({ ok: false, code: "read_failed", error: "place read failed" }, 502);
    const apifyKey = Deno.env.get("APIFY_KEY")?.trim() ?? "";
    const started = Date.now();
    const places = await Promise.all(((rows ?? []) as Array<Record<string, unknown>>).map(async (place) => {
      const t0 = Date.now();
      let built = false;
      try {
        if (measure === "google") {
          const gid = typeof place.google_place_id === "string" ? place.google_place_id : "";
          if (apifyKey && gid) {
            const g = await gatherGoogleMaps({ apifyKey, placeId: gid, gatherGoogleImages: 0, maxReviews: 0 });
            built = sharesFromGoogle(g.popularTimes) !== null;
          }
        } else {
          built = (await modelShares(admin, place)) !== null;
        }
      } catch {
        built = false;
      }
      return { id: place.id as string, ms: Date.now() - t0, built };
    }));
    return json({ ok: true, measure, wallMs: Date.now() - started, places, next: ids.at(-1) ?? null });
  }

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
      return { id, ok: false as const, error: errorMessage(e) };
    }
  }));

  const { data: after_rows, error: rushError } = ids.length > 0
    ? await readPlaces(admin, "id, visiting_hours", { raw: true }).in("id", ids)
    : { data: [], error: null };
  // A failed read is not "no table anywhere": the counts are null, and the
  // reply says why (rush_error) instead of reporting zeros as fact.
  let rush: { google: number; model: number; none: number } | null = null;
  if (!rushError) {
    rush = { google: 0, model: 0, none: 0 };
    for (const row of (after_rows ?? []) as Array<{ visiting_hours: { source?: string } | null }>) {
      const s = row.visiting_hours?.source;
      if (s === "google" || s === "model") rush[s]++;
      else rush.none++;
    }
  }
  const failed = results.filter((r) => !r.ok);
  const next = ids.length > 0 ? ids[ids.length - 1] : null;
  const done = ids.length < limit;
  console.log(JSON.stringify({ fn: "internal-places-deep-update", event: "batch", callerName, after, asked: ids.length, failed: failed.length, rush, ...(rushError ? { rush_error: rushError.message } : {}), done }));
  return json({
    ok: true,
    done,
    next,
    asked: ids.length,
    updated: ids.length - failed.length,
    failed: failed.length,
    rush,
    ...(rushError ? { rush_error: rushError.message } : {}),
    errors: failed.map((f) => ({ id: f.id, error: (f as { error: string }).error })),
  });
}
