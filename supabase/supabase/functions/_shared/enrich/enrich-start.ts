// Starting an Enrich run. Render runs every Enrich: one place starts enrich
// single place, a list starts enrich multiple places, and Render decides how
// many run at once. The callers: Enrich pressed in admin or Business
// (enrich-place-handler.ts, admin-place-enrich and business-place-enrich),
// Create (create-place.ts, on_create), a guest's view or vote at its
// threshold (place-requests.ts, on_visit), the agent Enrich (agent-enrich.ts)
// and the smoke Enrich (smoke-enrich.ts).
//
// Before Render is called each place is claimed: marked enriching (content_state
// = generating) only when it is not already, the only write before the profile
// exists. A place already enriching is skipped, never started twice. If Render
// refuses the run, a place still generating goes back to ready, enriched before
// or not (contentStateAfterRefusal, MESITA-6926). Render writes the profile once, at the end,
// through internal-enricher-place-write.
//
// There is one Enrich (MESITA-2799): the whole ladder, replacing what it finds;
// a person's edit survives only through its field pin, at the write.
//
// A place this start cannot use (not found, no Google Place ID, deleted) is
// skipped with its reason; it never fails the call for the places that can
// start. A start that fails after the claim gives every claimed place back
// (releaseClaims), so none stays Enriching with no run behind it.
//
// A start of more than one place is a batch: it is refused (402) when
// Firecrawl holds fewer than FIRECRAWL_FLOOR credits or its balance cannot be
// read, before any place is claimed (MESITA-5977). A view's start (`on_visit`)
// is held to the same floor even for one place (MESITA-6598): no person is
// there to see a run that spends Apify and OpenAI for nothing.
//
// The Google place id and the Enrichment page knobs ride on the job: Render
// has no database key. So do the Scout's and the Resolver's
// instructions and the Scout's per-place message, built here from the same
// constants and builder admin Enrichment renders, so what an operator reads is
// what the vendor receives. The saved Instagram and Facebook links ride too: a
// run that finds none keeps them, so Sync and Images still read them.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { RESOLVER_INSTRUCTIONS } from "./enrich-channel-discovery.ts";
import { loadEnrichConfig, type EnrichConfig } from "./enrich-config.ts";
import { buildScoutInput, SCOUT_INSTRUCTIONS } from "./enrich-serp.ts";
import { writePlace } from "../places/place-doc.ts";
import { isLiveManager } from "../business/place-access.ts";
import { readPlaces } from "../places/place-read.ts";
import { isPlaceDeleted } from "../places/place-state.ts";
import { publishBuiltPlace } from "./publish.ts";
import type { RunTrigger } from "./enrich-triggers.ts";
import { trimmedText } from "../core/input.ts";

const WORKFLOW = "mesita-monorepo";
const RENDER_TASK_RUNS = "https://api.render.com/v1/task-runs";

/** The most places one start may carry. */
export const ENRICH_MAX_PLACES = 50;

export type EnrichmentKnobs = {
  discoverWebsiteN: number;
  discoverInstagramN: number;
  discoverFacebookN: number;
  discoverOpentableN: number;
  discoverUbereatsN: number;
  perplexityPreset: string;
  scoutInstructions: string;
  resolverInstructions: string;
  gatherGoogleImages: number;
  gatherInstagramDepth: number;
  analyzeGoogleImages: number;
  analyzeInstagramImages: number;
  saveTotalImages: number;
  visionEnabled: boolean;
  saveImagesToStorage: boolean;
  imageAnalysisPrompt: string;
  imageSortingPrompt: string;
  visionModel: string;
  sortModel: string;
};

export type EnrichJob = {
  placeId: string;
  googlePlaceId: string;
  knobs?: EnrichmentKnobs;
  /** The profile at the moment enriching was marked. The write refuses a newer row. */
  baseUpdatedAt?: string | null;
  /** What queued this run; Render sends it back with the run's cost. */
  trigger?: RunTrigger;
  /** The Scout's message for this place. Render runs the Scout with it. */
  scoutInput?: string;
  /** The links the place holds now. Sync and Images read them when the run finds none. */
  savedInstagramUrl?: string | null;
  savedFacebookUrl?: string | null;
};

type KnobSource = Pick<
  EnrichConfig,
  | "discoverCandidates"
  | "perplexityPreset"
  | "enricherModel"
  | "gatherGoogleImages"
  | "gatherInstagramDepth"
  | "analyzeGoogleImages"
  | "analyzeInstagramImages"
  | "saveTotalImages"
  | "visionEnabled"
  | "saveImagesToStorage"
  | "imageAnalysisPrompt"
  | "imageSortingPrompt"
>;

/** The saved Enrichment page, in the shape Render reads. The Scout and
 *  Resolver texts are the same constants the console shows. */
export function enrichmentKnobs(cfg: KnobSource): EnrichmentKnobs {
  return {
    discoverWebsiteN: cfg.discoverCandidates.website_url,
    discoverInstagramN: cfg.discoverCandidates.instagram_url,
    discoverFacebookN: cfg.discoverCandidates.facebook_url,
    discoverOpentableN: cfg.discoverCandidates.opentable_url,
    discoverUbereatsN: cfg.discoverCandidates.uber_eats_url,
    perplexityPreset: cfg.perplexityPreset,
    scoutInstructions: SCOUT_INSTRUCTIONS,
    resolverInstructions: RESOLVER_INSTRUCTIONS,
    gatherGoogleImages: cfg.gatherGoogleImages,
    gatherInstagramDepth: cfg.gatherInstagramDepth,
    analyzeGoogleImages: cfg.analyzeGoogleImages,
    analyzeInstagramImages: cfg.analyzeInstagramImages,
    saveTotalImages: cfg.saveTotalImages,
    visionEnabled: cfg.visionEnabled,
    saveImagesToStorage: cfg.saveImagesToStorage,
    imageAnalysisPrompt: cfg.imageAnalysisPrompt,
    imageSortingPrompt: cfg.imageSortingPrompt,
    visionModel: cfg.enricherModel,
    sortModel: cfg.enricherModel,
  };
}

/** The profile fields the Scout's message is built from. */
const SAVED_KEYS = [
  "google_name",
  "name",
  "category",
  "category_label",
  "address",
  "website_url",
] as const;

/** The Scout's message for one place, from what the place already holds. */
export function scoutInputFor(saved: Record<string, unknown>): string | null {
  const name = trimmedText(saved.name) || trimmedText(saved.google_name);
  if (!name) return null;
  const category = trimmedText(saved.category_label) || trimmedText(saved.category);
  return buildScoutInput({
    name,
    locationLine: trimmedText(saved.address),
    category: category && category !== "undefined" ? category : null,
    website: trimmedText(saved.website_url) || null,
  });
}

/** Enriching is the state alone, not a profile field. */
export const ENRICHING_PATCH = { content_state: "generating" } as const;

/** The live secret is RENDER_KEY. RENDER_API_KEY is the older name. */
export function renderApiKey(env: { get(name: string): string | undefined }): string {
  return (env.get("RENDER_KEY") ?? env.get("RENDER_API_KEY") ?? "").trim();
}

export function enrichmentRun(jobs: readonly EnrichJob[]): { task: string; input: unknown[] } {
  if (jobs.length === 1) {
    return { task: `${WORKFLOW}/enrich-single-place`, input: [jobs[0]] };
  }
  return { task: `${WORKFLOW}/enrich-multiple-places`, input: [jobs] };
}

/** What a refused start leaves: ready. Since MESITA-6926 every place holds
 *  Create's door profile before its first build, so a never-built place is
 *  shown too; the failed run row records the miss and a view retries it. */
export function contentStateAfterRefusal(row: {
  content_state: unknown;
  enriched_at: unknown;
}): "ready" | null {
  if (row.content_state !== "generating") return null;
  return "ready";
}

export type EnrichStart =
  | { ok: true; task: string; started: string[]; skipped: string[]; skippedWhy: { placeId: string; reason: string }[] }
  | { ok: false; status: number; error: string; blocked?: "enriching" | "owned" };

/** The answer when every place asked for has an owner (MESITA-3934). */
const OWNED_NOT_ENRICHED = "This place has an owner: Enrich runs only on places with no owner.";

/** Places with a live owner (place_members role owner). Enrich never runs on
 *  them (Pato, MESITA-3934: "enrich must only run on not owned places"); the
 *  owner's profile is theirs. Update still runs. */
export function ownedPlaceIds(
  rows: readonly { place_id: string; expires_at: string; revoked_at: string | null }[],
  now: number = Date.now(),
): Set<string> {
  return new Set(rows.filter((row) => isLiveManager(row, now)).map((row) => row.place_id));
}

/** Firecrawl credits that must remain before a run of many places starts
 *  (MESITA-5977; the agent path's floor since MESITA-3242). Links spends about
 *  15 a place, and an empty plan still spends Apify and OpenAI for nothing.
 *  Render's twin (render/src/links-firecrawl.ts, read by enrich-multiple.ts)
 *  stops starting waves under it. */
export const FIRECRAWL_FLOOR = 100;

/** Firecrawl credits Links spends on one place, about. */
const FIRECRAWL_PER_PLACE = 15;

/** Null when Firecrawl's balance may pay for a run, else why not. The floor
 *  is the larger of FIRECRAWL_FLOOR and what `places` places spend. */
export function firecrawlRefusal(remaining: number | null, places = 0): string | null {
  if (remaining === null) return "Firecrawl's balance could not be read; no run started.";
  const floor = Math.max(FIRECRAWL_FLOOR, places * FIRECRAWL_PER_PLACE);
  if (remaining < floor) {
    return `Firecrawl has ${remaining} credits, under the floor of ${floor}; no run started.`;
  }
  return null;
}

/** A batch, or a start a view queued, must clear the Firecrawl floor first;
 *  one place an admin pressed does not, nor a caller that already checked. */
export function heldToFirecrawlFloor(input: {
  places: number;
  trigger?: RunTrigger;
  firecrawlChecked?: boolean;
}): boolean {
  if (input.firecrawlChecked) return false;
  return input.places > 1 || input.trigger === "on_visit";
}

/** How long a vendor call may take before it is cut off. */
const VENDOR_TIMEOUT_MS = 30_000;

/** Firecrawl's remaining credits, or null when the answer has none. */
export async function firecrawlCredits(
  env: { get(name: string): string | undefined },
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  const key = (env.get("FIRECRAWL_KEY") ?? "").trim();
  if (!key) return null;
  try {
    const res = await fetchImpl("https://api.firecrawl.dev/v2/team/credit-usage", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = await res.json() as { data?: Record<string, unknown> };
    const n = body?.data?.remainingCredits ?? body?.data?.remaining_credits;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** The answer when every place asked for is already enriching. */
const ALREADY_ENRICHING = "Already enriching.";

/**
 * Every start claims each place: it marks a place enriching only when it is
 * not already. A place a run already holds is skipped, so a second press, or
 * a guest vote racing an admin press, never pays Render twice. When nothing
 * is left to start the answer is 409 `blocked: "enriching"` (MESITA-2805).
 * A run that died leaves the place enriching until the hourly sweep frees it
 * once it has been enriching for 6 hours (MESITA-2804), so the refusal holds
 * for at most that long.
 */
export function splitClaims(
  placeIds: readonly string[],
  claimed: readonly boolean[],
): { started: string[]; skipped: string[] } {
  const started: string[] = [];
  const skipped: string[] = [];
  placeIds.forEach((id, index) => (claimed[index] ? started : skipped).push(id));
  return { started, skipped };
}

/** Gives claimed places back after a start that failed: ready, and a place
 *  still building is published. A place no longer generating keeps its state. */
async function releaseClaims(admin: SupabaseClient, ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map(async (id) => {
    try {
      // content_state lives on places, enriched_at on place_enrichment: the
      // shared reader carries both.
      const { data, error } = await readPlaces(admin, "content_state, enriched_at")
        .eq("id", id)
        .maybeSingle();
      if (error || !data) return;
      const next = contentStateAfterRefusal(data as { content_state: unknown; enriched_at: unknown });
      if (next) await writePlace(admin, { mode: "update", id, patch: { content_state: next } });
      // A first build that never started publishes the door profile (MESITA-6926).
      await publishBuiltPlace(admin, id);
    } catch (err) {
      console.error(`[enrich-start] ${id}: claim not released: ${err instanceof Error ? err.message : String(err)}`);
    }
  }));
}

export async function startEnrichment(
  admin: SupabaseClient,
  opts: {
    placeIds: readonly string[];
    env?: { get(name: string): string | undefined };
    fetchImpl?: typeof fetch;
    /** The caller already held Firecrawl to the floor (the agent path). */
    firecrawlChecked?: boolean;
    /** What queued the run, stored with its cost; a Run now is the default. */
    trigger?: RunTrigger;
  },
): Promise<EnrichStart> {
  const placeIds = [...new Set(opts.placeIds.map((id) => id.trim()).filter(Boolean))];
  if (placeIds.length === 0) return { ok: false, status: 400, error: "Missing placeId" };
  if (placeIds.length > ENRICH_MAX_PLACES) {
    return { ok: false, status: 400, error: `At most ${ENRICH_MAX_PLACES} places per enrich call.` };
  }
  const { data: places, error: placeErr } = await readPlaces(admin, ["id", "state", "google_place_id", "instagram_url", "facebook_url", ...SAVED_KEYS].join(", "), { raw: true })
    .in("id", placeIds);
  if (placeErr) return { ok: false, status: 500, error: `places: ${placeErr.message}` };
  const rows = new Map((places ?? []).map((row) => {
    const record = row as unknown as Record<string, unknown>;
    return [String(record.id), record] as const;
  }));
  // One unusable id skips alone, with its reason; the rest still start.
  const unusable: { placeId: string; reason: string; status: number }[] = [];
  const usableIds: string[] = [];
  for (const id of placeIds) {
    const row = rows.get(id);
    if (!row) unusable.push({ placeId: id, reason: "Place not found", status: 404 });
    else if (isPlaceDeleted(row.state)) {
      unusable.push({ placeId: id, reason: "Place is deleted: never enriched.", status: 409 });
    } else if (!trimmedText(row.google_place_id)) {
      unusable.push({ placeId: id, reason: "Place has no Google Place ID — nothing to enrich from.", status: 422 });
    } else usableIds.push(id);
  }
  if (usableIds.length === 0) {
    const first = unusable[0];
    return { ok: false, status: first.status, error: first.reason };
  }

  const { data: owners, error: ownerErr } = await admin
    .from("place_members")
    .select("place_id, expires_at, revoked_at")
    .in("place_id", usableIds)
    .eq("role", "owner")
    .is("revoked_at", null);
  if (ownerErr) return { ok: false, status: 500, error: `owners: ${ownerErr.message}` };
  const owned = ownedPlaceIds((owners ?? []) as { place_id: string; expires_at: string; revoked_at: string | null }[]);
  const unowned = usableIds.filter((id) => !owned.has(id));
  if (unowned.length === 0) {
    return { ok: false, status: 409, error: OWNED_NOT_ENRICHED, blocked: "owned" };
  }

  const key = renderApiKey(opts.env ?? Deno.env);
  if (!key) return { ok: false, status: 500, error: "Server misconfigured" };

  // A batch, and any view's start, is held to the Firecrawl floor before any
  // place is claimed, so a refusal leaves nothing enriching (MESITA-5977,
  // MESITA-6598). Render re-reads the balance before each later wave.
  if (heldToFirecrawlFloor({ places: unowned.length, trigger: opts.trigger, firecrawlChecked: opts.firecrawlChecked })) {
    const broke = firecrawlRefusal(await firecrawlCredits(opts.env ?? Deno.env, opts.fetchImpl));
    if (broke) return { ok: false, status: 402, error: broke };
  }

  const knobs = enrichmentKnobs(await loadEnrichConfig(admin));
  const marked = await Promise.all(unowned.map((id) =>
    writePlace(admin, {
      mode: "update",
      id,
      patch: { ...ENRICHING_PATCH },
      unlessWhile: "generating",
      select: "id",
      selectMode: "maybeSingle",
    })
  ));
  // A place this call did mark goes to Render even when another failed to mark:
  // leaving it out would strand it enriching.
  const claims = splitClaims(unowned, marked.map((row) => row.ok && !!row.row));
  const started = claims.started;
  const skipped = [
    ...claims.skipped,
    ...usableIds.filter((id) => owned.has(id)),
    ...unusable.map((u) => u.placeId),
  ];
  const failed = marked.find((row) => !row.ok);
  if (failed && !failed.ok && started.length === 0) {
    return { ok: false, status: 500, error: `The place was not marked enriching: ${failed.error}` };
  }
  if (started.length === 0) {
    return { ok: false, status: 409, error: ALREADY_ENRICHING, blocked: "enriching" };
  }

  // From here every exit that is not a started run gives the claims back.
  let handedOver = false;
  try {
    const { data: stamps, error: stampErr } = await readPlaces(admin, "id, updated_at", { raw: true })
      .in("id", started);
    if (stampErr) return { ok: false, status: 500, error: stampErr.message };
    const updatedAt = new Map((stamps ?? []).map((row) => [row.id as string, (row.updated_at ?? null) as string | null]));
    const jobs: EnrichJob[] = started.map((id) => {
      const row = rows.get(id) ?? {};
      const saved: Record<string, unknown> = {};
      for (const column of SAVED_KEYS) saved[column] = row[column] ?? null;
      const scoutInput = scoutInputFor(saved);
      return {
        placeId: id,
        googlePlaceId: trimmedText(row.google_place_id),
        knobs,
        baseUpdatedAt: updatedAt.get(id) ?? null,
        trigger: opts.trigger ?? "manual",
        ...(scoutInput ? { scoutInput } : {}),
        savedInstagramUrl: trimmedText(row.instagram_url) || null,
        savedFacebookUrl: trimmedText(row.facebook_url) || null,
      };
    });
    const run = enrichmentRun(jobs);
    const res = await (opts.fetchImpl ?? fetch)(RENDER_TASK_RUNS, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(run),
      signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text();
      return {
        ok: false,
        status: 502,
        error: detail.slice(0, 300) || `Render did not start the run (${res.status})`,
      };
    }
    handedOver = true;
    return {
      ok: true,
      task: run.task,
      started,
      skipped,
      skippedWhy: unusable.map(({ placeId, reason }) => ({ placeId, reason })),
    };
  } catch (err) {
    return { ok: false, status: 502, error: `Render did not start the run: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    if (!handedOver) await releaseClaims(admin, started);
  }
}
