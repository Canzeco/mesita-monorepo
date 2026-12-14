// Updation at create (MESITA-5285): an Update whose "First after N views" is 0
// runs right after the place is created, past the create response, then at
// views M, 2M… (place-requests.ts `viewCycleDue`).
//
// The first build is Create's own (MESITA-6926, create-place.ts): when it
// starts, neither Update runs (no Update mid-build); Create calls this only
// when the build could not start.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type EnrichmentConfig } from "../enrich/enrichment-config.ts";
import { reviewSnapshotFromPatch, runGooglePlaceUpdate, writeReviewObservation } from "./admin-google-place-update.ts";
import { writePlace } from "./place-doc.ts";
import { readPlaces } from "./place-read.ts";
import { runReviewsUpdate } from "./reviews-update.ts";

export type UpdationAtCreate = { fastUpdate: boolean; deepUpdate: boolean };

/** Which levels run at create: the ones whose first-after is 0 (and, for
 *  the Updates, switched on; MESITA-5288). */
export function updationAtCreate(
  config: Pick<
    EnrichmentConfig,
    | "updateEnabled"
    | "updateFirstAfterViews"
    | "reviewsUpdateEnabled"
    | "reviewsUpdateFirstAfterViews"
  >,
): UpdationAtCreate {
  return {
    fastUpdate: config.updateEnabled && config.updateFirstAfterViews === 0,
    deepUpdate: config.reviewsUpdateEnabled && config.reviewsUpdateFirstAfterViews === 0,
  };
}

export function anyAtCreate(due: UpdationAtCreate): boolean {
  return due.fastUpdate || due.deepUpdate;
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
    const snapErr = await writeReviewObservation(admin, placeId, snapshot);
    if (snapErr) console.error(`${tag} Fast Update snapshot: ${snapErr}`);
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
  const runs: Promise<void>[] = [];
  if (due.fastUpdate) {
    runs.push(
      (async () => {
        if (observation && await stampFastUpdateFromCreate(admin, placeId, observation, tag)) return;
        const r = await runGooglePlaceUpdate(admin, placeId, { via: `${callerName}/updation-at-create` });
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
