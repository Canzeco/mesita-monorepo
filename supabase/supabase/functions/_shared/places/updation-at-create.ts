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
import { runGooglePlaceUpdate } from "./admin-google-place-update.ts";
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

/** Runs the due levels on a just-created place. Never throws; logs misses. */
export async function runUpdationAtCreate(
  admin: SupabaseClient,
  placeId: string,
  due: UpdationAtCreate,
  callerName: string,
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
      runGooglePlaceUpdate(admin, placeId, { supabaseUrl }).then((r) => {
        if (!r.ok) console.error(`${tag} Fast Update did not run: ${r.error}`);
      }),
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
