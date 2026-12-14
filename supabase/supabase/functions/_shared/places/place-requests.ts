// Views — consumer demand for an Enrich run on a Created profile.
//
// Create mints a viewable profile (content_state ready, enriched_at null).
// Enriched is `place_profiles.enriched_at`. Every signed-in guest's view of a
// place counts once (place_request_apply; consumer-activity-track on
// `viewed`, MESITA-2642 — it replaced the guest vote). When request_count
// reaches the enrichment config's "Enrich after N views"
// (enrichRequestThreshold) this door starts the same Render run admin Enrich
// starts (_shared/enrich/enrich-start.ts): there is one Enrich. Admin Enrich never
// calls this door — that is the bypass.
//
// `enriching` tells the guest the place is mid-run after this view
// (MESITA-2952): the page loaded before the run began, so the guest whose
// view started it would otherwise never see the Enriching tag.
//
// THREE LEVELS ON ONE COUNT (MESITA-3934), each "first after N views, then
// every M views" (`viewCycleDue`): Fast Update (Google facts, `updateDue`),
// Deep Update (reviews and followers, `reviewsUpdateDue`) on every place, and
// Deep Enrich on a place with no owner. Deep Enrich's first run keeps the
// catch-up rule (any count at or past N while never enriched); its repeats,
// like both Updates, fire only on the NEW view that lands on N + kM. An
// Update never fires on the view that just started Enrich, nor mid-run.
//
// N = 0 (MESITA-5285): the level runs right after the place is created
// (_shared/places/updation-at-create.ts), then at views M, 2M…
//
// A FAILED FIRST ENRICH (MESITA-6598). A failed run leaves content_state
// failed, not enriching, and Render never retries, so views are the only retry
// loop. Views retry it at most once per VIEW_RETRY_COOLDOWN_HOURS and at most
// VIEW_RETRY_MAX_FAILED times in all (`firstEnrichViewRetryRefusal`), counted
// from place_enrichment_runs since the place's latest succeeded run. Past the
// cap only an admin's manual Enrich (which never comes through this door) or a
// succeeded run resets it. Both numbers are code constants, not
// discovery_config keys.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { loadEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { startEnrichment } from "../enrich/enrich-start.ts";
import {
  isPlaceEnriched,
  isPlaceEnriching,
  isPlaceListed,
  isPlaceProfileReady,
  isPlaceRequested,
} from "./place-state.ts";
import { readPlaces } from "./place-read.ts";

export const REQUEST_THRESHOLD_MIN = 0;

/** A view never retries a failed first Enrich sooner than this after the last failure. */
export const VIEW_RETRY_COOLDOWN_HOURS = 6;
/** Failed runs, since the latest success, after which views stop retrying. */
export const VIEW_RETRY_MAX_FAILED = 3;
/** Outcomes that count as a failed run: a reaped run spent its money too. */
const FAILED_RUN_OUTCOMES = new Set(["failed", "abandoned"]);
/** How many of a place's latest runs the guard reads. */
const VIEW_RETRY_RUNS_READ = 20;

export type EnrichRunRow = { outcome: unknown; started_at: unknown };

/**
 * Null when a view may retry a never-enriched place's Enrich, else why not
 * (MESITA-6598). Counts the failed runs since the latest succeeded one: three
 * or more refuse for good, one inside the cooldown refuses for now. A run
 * with an unreadable start counts as just now, so the guard fails closed.
 */
export function firstEnrichViewRetryRefusal(
  runs: readonly EnrichRunRow[],
  now: number = Date.now(),
): string | null {
  const at = (run: EnrichRunRow) => {
    const t = Date.parse(String(run.started_at ?? ""));
    return Number.isFinite(t) ? t : now;
  };
  const newestFirst = [...runs].sort((a, b) => at(b) - at(a));
  const failed: number[] = [];
  for (const run of newestFirst) {
    if (run.outcome === "succeeded") break;
    if (FAILED_RUN_OUTCOMES.has(String(run.outcome))) failed.push(at(run));
  }
  if (failed.length >= VIEW_RETRY_MAX_FAILED) {
    return `${failed.length} Enrich runs failed: views no longer retry it; an admin Enrich does.`;
  }
  const cooldownMs = VIEW_RETRY_COOLDOWN_HOURS * 60 * 60 * 1000;
  if (failed.some((t) => now - t < cooldownMs)) {
    return `An Enrich run failed less than ${VIEW_RETRY_COOLDOWN_HOURS} hours ago: views retry it later.`;
  }
  return null;
}

/** The guard over this place's latest runs. A read that fails refuses: a
 *  missed retry costs a view, a missed refusal costs a paid run. */
export async function loadFirstEnrichViewRetryRefusal(
  admin: SupabaseClient,
  placeId: string,
  now: number = Date.now(),
): Promise<string | null> {
  const { data, error } = await admin
    .from("place_enrichment_runs")
    .select("outcome, started_at")
    .eq("place_id", placeId)
    .not("outcome", "is", null)
    .order("started_at", { ascending: false })
    .limit(VIEW_RETRY_RUNS_READ);
  if (error) return `The place's Enrich runs could not be read (${error.message}); no run started.`;
  return firstEnrichViewRetryRefusal((data ?? []) as EnrichRunRow[], now);
}
export const REQUEST_THRESHOLD_MAX = 100;

export type PlaceRequestLifecycle = "listed" | "requested" | "enriched";

export type PlaceRequestState = {
  request_count: number;
  request_threshold: number;
  requested: boolean;
  is_profile_ready: boolean;
  is_enriched: boolean;
  request_lifecycle: PlaceRequestLifecycle;
  enrichment_triggered: boolean;
};

/**
 * Enriched is enriched_at alone (an Enrich run completed). Create is ready +
 * no stamp — still listed/requested. `enrichedAt` is required; `ready` never
 * stands in for it (MESITA-2154).
 */
export function placeRequestLifecycle(input: {
  requestCount: number;
  enrichedAt: unknown;
}): PlaceRequestLifecycle {
  if (isPlaceEnriched(input.enrichedAt)) return "enriched";
  if (
    isPlaceRequested({
      requestCount: input.requestCount,
      enrichedAt: input.enrichedAt,
    })
  ) {
    return "requested";
  }
  return "listed";
}

/** Consumer-driven auto-enrich. Admin Run-now never consults this. */
export function shouldTriggerRequestEnrichment(input: {
  requestCount: number;
  threshold: number;
  contentState: unknown;
  enrichedAt: unknown;
}): boolean {
  if (isPlaceEnriched(input.enrichedAt)) return false;
  if (isPlaceEnriching(input.contentState)) return false;
  if (input.threshold < REQUEST_THRESHOLD_MIN) return false;
  // N = 0: the create already started it; a view catches up a run that failed.
  return input.requestCount >= Math.max(1, input.threshold);
}

/**
 * "First after N views, then every M views" (MESITA-3934): due at N, N+M,
 * N+2M… M = 0 runs it once, at N. N = 0 is the create itself (count 0,
 * MESITA-5285), so a view is due at M, 2M…
 */
export function viewCycleDue(input: { count: number; firstAfter: number; every: number }): boolean {
  const { count, firstAfter, every } = input;
  if (firstAfter < 0 || count < firstAfter) return false;
  if (count === firstAfter) return true;
  return every >= 1 && (count - firstAfter) % every === 0;
}

/** Cyclical Update on a NEW view, enriched or not. */
export function shouldTriggerViewUpdate(input: {
  inserted: boolean;
  requestCount: number;
  firstAfter: number;
  everyViews: number;
  contentState: unknown;
  enrichmentTriggered: boolean;
}): boolean {
  if (!input.inserted || input.enrichmentTriggered) return false;
  if (isPlaceEnriching(input.contentState)) return false;
  return viewCycleDue({ count: input.requestCount, firstAfter: input.firstAfter, every: input.everyViews });
}

/** Deep Enrich again on an enriched place (MESITA-3934): a NEW view landing
 *  on first-after + k × every. The first run is shouldTriggerRequestEnrichment. */
export function shouldTriggerRepeatEnrichment(input: {
  inserted: boolean;
  requestCount: number;
  threshold: number;
  everyViews: number;
  contentState: unknown;
  enrichedAt: unknown;
}): boolean {
  if (!input.inserted || !isPlaceEnriched(input.enrichedAt)) return false;
  if (isPlaceEnriching(input.contentState)) return false;
  if (input.everyViews < 1 || input.requestCount <= input.threshold) return false;
  return viewCycleDue({ count: input.requestCount, firstAfter: input.threshold, every: input.everyViews });
}

export function placeRequestState(input: {
  requestCount: number;
  threshold: number;
  requested: boolean;
  contentState: unknown;
  enrichedAt: unknown;
  enrichmentTriggered?: boolean;
}): PlaceRequestState {
  const request_count = Math.max(0, Math.trunc(input.requestCount));
  const request_threshold = Math.min(
    REQUEST_THRESHOLD_MAX,
    Math.max(REQUEST_THRESHOLD_MIN, Math.trunc(input.threshold)),
  );
  return {
    request_count,
    request_threshold,
    requested: input.requested,
    is_profile_ready: isPlaceProfileReady(input.contentState),
    is_enriched: isPlaceEnriched(input.enrichedAt),
    request_lifecycle: placeRequestLifecycle({
      requestCount: request_count,
      enrichedAt: input.enrichedAt,
    }),
    enrichment_triggered: input.enrichmentTriggered === true,
  };
}

/** Create runs the first build (MESITA-6926), so the first-after is always 0:
 *  a view only retries a first build that failed, and Rebuild repeats at
 *  views M, 2M… There is no setting for it. */
export const FIRST_BUILD_AT_CREATE = 0;

/** The views threshold the place readers report: always FIRST_BUILD_AT_CREATE. */
export function loadRequestThreshold(_admin: SupabaseClient): Promise<number> {
  return Promise.resolve(FIRST_BUILD_AT_CREATE);
}

export async function applyPlaceRequest(
  admin: SupabaseClient,
  opts: {
    consumerId: string;
    placeId: string;
    callerName: string;
  },
): Promise<
  | { ok: true; state: PlaceRequestState; enriching: boolean; updateDue: boolean; reviewsUpdateDue: boolean }
  | { ok: false; status: number; error: string; code?: string }
> {
  const { data: place, error: placeErr } = await readPlaces(admin, "id, state, content_state, google_place_id, request_count, enriched_at")
    .eq("id", opts.placeId)
    .maybeSingle();
  if (placeErr) {
    return { ok: false, status: 500, error: placeErr.message };
  }
  if (!place) {
    return { ok: false, status: 404, error: "Place not found", code: "place_not_found" };
  }
  if (!isPlaceListed((place as { state?: unknown }).state)) {
    return {
      ok: false,
      status: 404,
      error: "Place not found",
      code: "place_not_found",
    };
  }

  const config = await loadEnrichmentConfig(admin);
  const threshold = FIRST_BUILD_AT_CREATE;
  const contentState = (place as { content_state?: unknown }).content_state;
  const enrichedAt = (place as { enriched_at?: unknown }).enriched_at;
  const existingCount = Number((place as { request_count?: unknown }).request_count) || 0;
  const googlePlaceId = String(
    (place as { google_place_id?: unknown }).google_place_id ?? "",
  ).trim();

  // Every view counts, Enriched or not: the count drives Update after Enrich.
  const { data: applied, error: rpcErr } = await admin.rpc("place_request_apply", {
    p_consumer_id: opts.consumerId,
    p_place_id: opts.placeId,
  });
  if (rpcErr) {
    return { ok: false, status: 500, error: rpcErr.message };
  }
  const row = Array.isArray(applied) ? applied[0] : applied;
  const requestCount = Number((row as { request_count?: unknown } | null)?.request_count);
  const count = Number.isFinite(requestCount) ? requestCount : existingCount;
  const inserted = (row as { inserted?: unknown } | null)?.inserted === true;

  let enrichmentTriggered = false;
  // Another guest's run won the claim between our read and our start.
  let claimedElsewhere = false;
  const enrichDue = shouldTriggerRequestEnrichment({
    requestCount: count,
    threshold,
    contentState,
    enrichedAt,
  }) || shouldTriggerRepeatEnrichment({
    inserted,
    requestCount: count,
    threshold,
    everyViews: config.enrichEveryViews,
    contentState,
    enrichedAt,
  });
  if (enrichDue) {
    // The vote already counted, so nothing below fails the request. A missing
    // spine cannot be enriched (Admin adds the id later). The claim loses to a
    // run already in flight (another guest's vote). A refused start is logged
    // and the place goes back to ready or failed, so the next vote retries.
    // A never-enriched place whose runs keep failing is retried by views at
    // most once per cooldown and VIEW_RETRY_MAX_FAILED times (MESITA-6598).
    const retryRefusal = googlePlaceId && !isPlaceEnriched(enrichedAt)
      ? await loadFirstEnrichViewRetryRefusal(admin, opts.placeId)
      : null;
    if (retryRefusal) {
      console.log(`[${opts.callerName}] ${opts.placeId}: the view did not start an Enrich run: ${retryRefusal}`);
    } else if (googlePlaceId) {
      const started = await startEnrichment(admin, { placeIds: [opts.placeId], trigger: "on_visit" });
      if (started.ok) {
        enrichmentTriggered = true;
      } else if (started.blocked === "enriching") {
        claimedElsewhere = true;
      } else if (started.blocked === "owned") {
        // A place with an owner is never enriched (MESITA-3934): no log.
      } else {
        console.error(
          `[${opts.callerName}] the view did not start an Enrich run: ${started.error}`,
        );
      }
    }
  }

  const updateDue = config.updateEnabled && googlePlaceId !== "" && !claimedElsewhere && shouldTriggerViewUpdate({
    inserted,
    requestCount: count,
    firstAfter: config.updateFirstAfterViews,
    everyViews: config.updateEveryViews,
    contentState,
    enrichmentTriggered,
  });

  const reviewsUpdateDue = config.reviewsUpdateEnabled && !claimedElsewhere && shouldTriggerViewUpdate({
    inserted,
    requestCount: count,
    firstAfter: config.reviewsUpdateFirstAfterViews,
    everyViews: config.reviewsUpdateEveryViews,
    contentState,
    enrichmentTriggered,
  });

  return {
    ok: true,
    state: placeRequestState({
      requestCount: count,
      threshold,
      requested: true,
      contentState,
      enrichedAt,
      enrichmentTriggered,
    }),
    enriching: enrichmentTriggered || claimedElsewhere || isPlaceEnriching(contentState),
    updateDue,
    reviewsUpdateDue,
  };
}
