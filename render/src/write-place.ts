// Render talks to one Edge Function. It does not open the database.

import type { PhotoAnalysis } from "./images.ts";
import type { RanSteps } from "./steps.ts";
import { type CostLedger, PRICES_READ_ON } from "./cost.ts";
import { deadline, WRITE_TIMEOUT_MS } from "./timeout.ts";
import { errorMessage } from "./run-log.ts";

/** What the run spent, per step (MESITA-2806). The write stores it as one
 *  place_enrichment_runs row; an estimate, never a cap. */
type RunCost = {
  startedAt: string;
  pricesReadOn: string;
  usd: number;
  steps: { step: string; vendor: string; usd: number; calls: number }[];
  /** What queued the run, from the job; the write records it. */
  trigger: string;
};

/** The run's cost as the write stores it. */
export function runCost(ledger: CostLedger, startedAt: string, trigger = "manual"): RunCost {
  return { startedAt, pricesReadOn: PRICES_READ_ON, usd: ledger.totalUsd(), steps: ledger.byStep(), trigger };
}

const WRITE_FUNCTION = "internal-enricher-place-write";

/** SUPABASE_URL and ENRICH_WRITE_KEY, trimmed; an unset one is "". The key is
 *  the only credential Render holds for Supabase. */
export function writeAccess(): { supabaseUrl: string; writeKey: string } {
  return {
    supabaseUrl: process.env.SUPABASE_URL?.trim() ?? "",
    writeKey: process.env.ENRICH_WRITE_KEY?.trim() ?? "",
  };
}

/** An Edge Function's URL on the project at `supabaseUrl`. */
export function edgeFunctionUrl(supabaseUrl: string, name: string): string {
  return `${supabaseUrl.replace(/\/$/, "")}/functions/v1/${name}`;
}

/** A JSON POST to an internal Edge Function, authorized by the write key. */
export function edgeFunctionPost(writeKey: string, body: unknown, signal: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${writeKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal,
  };
}

/** The one write function's URL. */
export function writePlaceUrl(supabaseUrl: string): string {
  return edgeFunctionUrl(supabaseUrl, WRITE_FUNCTION);
}

/** The one commit body. Steps and the Scout's read ride beside the profile:
 *  the write stamps the steps, and the read grounds the Presentation. */
export function commitBody(
  placeId: string,
  built: {
    patch: Record<string, unknown>;
    mirrorPhotos: boolean;
    photoAnalyses: PhotoAnalysis[];
    steps: RanSteps;
    serpSummary: string | null;
  },
  baseUpdatedAt?: string | null,
  cost?: RunCost,
): Record<string, unknown> {
  return {
    placeId,
    patch: built.patch,
    mirrorPhotos: built.mirrorPhotos,
    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
    ...(built.photoAnalyses.length > 0 ? { photoAnalyses: built.photoAnalyses } : {}),
    ...(Object.keys(built.steps).length > 0 ? { steps: built.steps } : {}),
    ...(built.serpSummary ? { serpSummary: built.serpSummary } : {}),
    ...(cost ? { cost } : {}),
  };
}

/** Commits the finished profile through the write function. Throws when the
 *  write refuses it (409 when the profile changed since the claim) or does not
 *  answer within WRITE_TIMEOUT_MS. */
export async function writeFinishedPlace(
  placeId: string,
  built: Parameters<typeof commitBody>[1],
  baseUpdatedAt?: string | null,
  cost?: RunCost,
): Promise<{ placeId: string }> {
  const { supabaseUrl, writeKey } = writeAccess();
  if (!supabaseUrl || !writeKey) {
    throw new Error("Render is missing SUPABASE_URL or ENRICH_WRITE_KEY");
  }
  const res = await fetch(
    writePlaceUrl(supabaseUrl),
    edgeFunctionPost(writeKey, commitBody(placeId, built, baseUpdatedAt, cost), deadline(WRITE_TIMEOUT_MS)),
  );
  const body = await res.json().catch(() => null) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !body?.ok) {
    throw new Error(body?.error || `write place failed (${res.status})`);
  }
  return { placeId };
}

// Sent before a failed task exits. The function turns enriching off. A
// failure here must not replace the error that failed the run. `closed` is
// the liveness halt: the function also records Google's CLOSED_PERMANENTLY and
// stamps Details failed with that reason.
// A stop carries the run's cost when the task had one: a failed run still paid.
export function stopEnrichingBody(
  placeId: string,
  opts: { closed?: boolean; cost?: RunCost } = {},
): { placeId: string; stop: true; closed?: true; cost?: RunCost } {
  return {
    placeId,
    stop: true,
    ...(opts.closed ? { closed: true as const } : {}),
    ...(opts.cost ? { cost: opts.cost } : {}),
  };
}

/** Sends the stop for one place. Never throws: a failure is logged. */
export async function stopEnriching(
  placeId: string,
  opts: { closed?: boolean; cost?: RunCost } = {},
): Promise<void> {
  const id = placeId.trim();
  const { supabaseUrl, writeKey } = writeAccess();
  if (!id) return;
  if (!supabaseUrl || !writeKey) {
    // The place stays enriching until the hourly sweep (MESITA-2804) frees it once it has been enriching for 6 hours.
    const missing = [!supabaseUrl && "SUPABASE_URL", !writeKey && "ENRICH_WRITE_KEY"].filter(Boolean).join(", ");
    console.error(`[enrich] stop enriching skipped for ${id}: missing ${missing}`);
    return;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(writePlaceUrl(supabaseUrl), edgeFunctionPost(writeKey, stopEnrichingBody(id, opts), ctrl.signal));
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { error?: string } | null;
      console.error(`[enrich] stop enriching failed: ${body?.error || res.status}`);
    }
  } catch (err) {
    const why = errorMessage(err);
    console.error(`[enrich] stop enriching failed: ${why}`);
  } finally {
    clearTimeout(timer);
  }
}
