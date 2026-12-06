// Updation at create (MESITA-5285): a level whose "First after N views" is 0
// runs right after the place is created, past the create response, then at
// views M, 2M… (place-requests.ts `viewCycleDue`).
//
// Deep Enrich wins, like the view rule: when it starts, neither Update runs
// (no Update mid-run). A place with an owner is never enriched
// (startEnrichment refuses it), so its zero-N Updates run instead.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type EnrichmentConfig } from "../enrich/enrichment-config.ts";
import { startEnrichment } from "../enrich/enrich-start.ts";
import { reviewSnapshotFromPatch, runGooglePlaceUpdate } from "./admin-google-place-update.ts";
import { writePlace } from "./place-doc.ts";
import { readPlaces } from "./place-read.ts";
import { runReviewsUpdate } from "./reviews-update.ts";

export type UpdationAtCreate = { deepEnrich: boolean; fastUpdate: boolean; deepUpdate: boolean };

/** Which levels run at create: the ones whose first-after is 0 (and, for
 *  the Updates, switched on; MESITA-5288). */
export function updationAtCreate(
  config: Pick<
    EnrichmentConfig,
    | "enrichRequestThreshold"
    | "updateEnabled"
    | "updateFirstAfterViews"
    | "reviewsUpdateEnabled"
    | "reviewsUpdateFirstAfterViews"
  >,
): UpdationAtCreate {
  return {
    deepEnrich: config.enrichRequestThreshold === 0,
    fastUpdate: config.updateEnabled && config.updateFirstAfterViews === 0,
    deepUpdate: config.reviewsUpdateEnabled && config.reviewsUpdateFirstAfterViews === 0,
  };
}

export function anyAtCreate(due: UpdationAtCreate): boolean {
  return due.deepEnrich || due.fastUpdate || due.deepUpdate;
}

/** What create just read from Google (MESITA-6204): the Details call that made
 *  the place already is a Fast Update's observation, so a due Fast Update
 *  stamps it instead of paying for a second call. `reviewPatch` is the
 *  google_* numbers create stored. */
export type CreateObservation = { googlePlaceId: string; reviewPatch: Record<string, unknown> };

/** Stamps source_sync.lastGoogleUpdateAt and the review snapshot from the
 *  create's own Google read. False when a write failed (the caller then runs
 *  the real Fast Update). */
async function stampFastUpdateFromCreate(
  admin: SupabaseClient,
  placeId: string,
  observation: CreateObservation,
  tag: string,
): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await readPlaces(admin, "source_sync", { raw: true }).eq("id", placeId).maybeSingle();
  if (error) {
    console.error(`${tag} Fast Update stamp read: ${error.message}`);
    return false;
  }
  const prior = data?.source_sync && typeof data.source_sync === "object"
    ? data.source_sync as Record<string, unknown>
    : {};
  const written = await writePlace(admin, {
    mode: "update",
    id: placeId,
    patch: { source_sync: { ...prior, lastGoogleUpdateAt: now, lastGoogleUpdateVia: "create" } },
  });
  if (!written.ok) {
    console.error(`${tag} Fast Update stamp: ${written.error}`);
    return false;
  }
  const snapshot = reviewSnapshotFromPatch(observation.reviewPatch, observation.googlePlaceId, now);
  if (snapshot) {
    const { error: snapErr } = await admin.from("google_review_observations").upsert({
      place_id: placeId,
      google_place_id: snapshot.googlePlaceId,
      observed_at: snapshot.observedAt,
      review_count: snapshot.reviewCount,
      stars: snapshot.stars,
    }, { onConflict: "place_id,observed_at", ignoreDuplicates: true });
    if (snapErr) console.error(`${tag} Fast Update snapshot: ${snapErr.message}`);
  }
  return true;
}

/** Runs the due levels on a just-created place. Never throws; logs misses. */
export async function runUpdationAtCreate(
  admin: SupabaseClient,
  placeId: string,
  due: UpdationAtCreate,
  callerName: string,
  observation?: CreateObservation,
): Promise<void> {
  const tag = `[${callerName}/updation-at-create]`;
  if (due.deepEnrich) {
    const started = await startEnrichment(admin, { placeIds: [placeId], trigger: "on_create" });
    if (started.ok || started.blocked === "enriching") return;
    if (started.blocked !== "owned") {
      console.error(`${tag} Deep Enrich did not start: ${started.error}`);
    }
  }
  const runs: Promise<void>[] = [];
  if (due.fastUpdate) {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    runs.push(
      (async () => {
        if (observation && await stampFastUpdateFromCreate(admin, placeId, observation, tag)) return;
        const r = await runGooglePlaceUpdate(admin, placeId, { supabaseUrl });
        if (!r.ok) console.error(`${tag} Fast Update did not run: ${r.error}`);
      })(),
    );
  }
  if (due.deepUpdate) {
    runs.push(
      runReviewsUpdate(admin, placeId).then((r) => {
        if (!r.ok) console.error(`${tag} Deep Update did not run: ${r.error}`);
      }),
    );
  }
  await Promise.all(runs);
}
