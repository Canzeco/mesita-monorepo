// One run of Multiple Places: what it asks first, the one batch it sends, and
// what each place's row says after. Every run is ONE server action that calls
// all its edge functions at once (MESITA-3085): the browser runs server
// actions one at a time, so a call per row ran the rows in series.

import {
  createPlacesFromGooglePlaceIds,
  enrichPlacesAll,
  searchPlacesByGoogleIds,
  writePlaces,
} from "./actions";
import { rowsAfterThrow, type BatchRow, type Recheck, type RecheckResult } from "./batch-throw";
import { ACTION_LABEL, type CrenupAction } from "./pipeline";

/** Delete asks for the typed count past this many places. */
const DELETE_TYPE_OVER = 10;

export function placesWord(n: number): string {
  return n === 1 ? "1 place" : `${n} places`;
}

/** What each write means, said before it runs. Fast Update is free and shows
 *  guests nothing new, so it alone runs at once. */
const ASK: Record<Exclude<CrenupAction, "google-update">, string> = {
  create: "The full paid build runs for each one.",
  "reviews-update": "One paid scrape each: reviews and followers.",
  enrich: "The whole build again, paid. Places with an owner are skipped.",
  list: "Guests will see them.",
  unlist: "Guests stop seeing them.",
  delete: "You cannot undo this here.",
};

export type RunConfirm = {
  title: string;
  body: string;
  /** The number the operator types before the run, when the action needs it. */
  typed: string | null;
};

/** The question a run asks first, or null when it needs none. */
export function runConfirm(action: CrenupAction, n: number): RunConfirm | null {
  if (action === "google-update") return null;
  return {
    title: `${ACTION_LABEL[action]} ${placesWord(n)}?`,
    body: ASK[action],
    typed: action === "delete" && n > DELETE_TYPE_OVER ? String(n) : null,
  };
}

/** The same question as one line (Single Place's Rebuild). */
export function confirmFor(action: CrenupAction, n: number): string | null {
  const c = runConfirm(action, n);
  return c && `${c.title} ${c.body}`;
}

/** Whether a run may start. `answer` is null until the operator presses the
 *  confirm button; past 10 places Delete also needs the exact count typed. */
export function mayRun(action: CrenupAction, n: number, answer: { typed: string } | null): boolean {
  if (n < 1) return false;
  const c = runConfirm(action, n);
  if (c === null) return true;
  if (answer === null) return false;
  return c.typed === null || answer.typed.trim() === c.typed;
}

// Every Google Place ID resolved to its Mesita place with ONE search call,
// which takes 250. An ID missing from the map is not on Mesita.
async function resolveMesitaIds(googleIds: string[]): Promise<RecheckResult> {
  const r = await searchPlacesByGoogleIds(googleIds);
  if (!r.ok) return { ok: false, error: r.error };
  const found = new Map<string, Recheck>();
  for (const hit of r.data) {
    if (!hit.google_place_id) continue;
    found.set(hit.google_place_id, {
      placeId: hit.id,
      name: hit.name || hit.google_name || "",
      listed: hit.listed,
      state: hit.state,
      enriching: hit.enriching,
    });
  }
  return { ok: true, found };
}

const message = (err: unknown) => (err instanceof Error ? err.message : "Unexpected error");

/** Run one action over the list, keyed by Google Place ID. Never throws: a
 *  lost answer is looked up again, and no row reads failed until that read
 *  says the write did not land (batch-throw.ts). */
export async function runPlaces(action: CrenupAction, ids: string[]): Promise<Record<string, BatchRow>> {
  try {
    return action === "create" ? await runCreate(ids) : await runOnMesita(ids, action);
  } catch (err) {
    const recheck = await resolveMesitaIds(ids).catch(
      (e: unknown): RecheckResult => ({ ok: false, error: message(e) }),
    );
    return rowsAfterThrow(action, ids, message(err), recheck);
  }
}

async function runCreate(googleIds: string[]): Promise<Record<string, BatchRow>> {
  const created = await createPlacesFromGooglePlaceIds(googleIds);
  return Object.fromEntries(
    googleIds.map((id): [string, BatchRow] => {
      const r = created[id];
      if (!r) return [id, { state: "error", error: "No result" }];
      if (!r.ok) return [id, { state: "error", error: r.error }];
      return r.alreadyExisted
        ? [id, { state: "existed", name: r.name, detail: "Already on Mesita", placeId: r.placeId, alreadyExisted: true }]
        : [id, { state: "ok", name: r.name, detail: "Created, building", placeId: r.placeId }];
    }),
  );
}

// A write on places already on Mesita: one fresh lookup for the whole list,
// then one batch for every place found. Rebuild starts its chunks of 50 at
// once; Render queues them.
async function runOnMesita(
  googleIds: string[],
  action: Exclude<CrenupAction, "create">,
): Promise<Record<string, BatchRow>> {
  const lookup = await resolveMesitaIds(googleIds);
  if (!lookup.ok) {
    return Object.fromEntries(
      googleIds.map((id): [string, BatchRow] => [id, { state: "error", error: lookup.error }]),
    );
  }
  // A deleted (archived) place is never sent to a paid write.
  const paid = action === "enrich" || action === "google-update" || action === "reviews-update";
  const placeIds = googleIds
    .map((id) => lookup.found.get(id))
    .filter((found): found is Recheck => Boolean(found) && !(paid && found?.state === "archived"))
    .map((found) => found.placeId);
  const written: Record<string, { ok: true; data: unknown } | { ok: false; error: string }> =
    placeIds.length === 0
      ? {}
      : action === "enrich"
        ? await enrichPlacesAll(placeIds)
        : await writePlaces(placeIds, action);
  return Object.fromEntries(
    googleIds.map((googleId): [string, BatchRow] => {
      const found = lookup.found.get(googleId);
      if (!found) return [googleId, { state: "error", error: "Not on Mesita" }];
      const name = found.name;
      if (paid && found.state === "archived") {
        return [googleId, { state: "refused", name, detail: "Skipped, deleted" }];
      }
      const r = written[found.placeId];
      if (!r) return [googleId, { state: "error", name, error: "No result" }];
      if (!r.ok) return [googleId, { state: "error", name, error: r.error }];
      if (action === "enrich") {
        return r.data === "skipped"
          ? [googleId, { state: "refused", name, detail: "Skipped, has an owner or is already building" }]
          : [googleId, { state: "enriching", name, detail: "Rebuild started" }];
      }
      return [googleId, { state: "ok", name, detail: DONE[action] }];
    }),
  );
}

const DONE: Record<Exclude<CrenupAction, "create" | "enrich">, string> = {
  "google-update": "Google data refreshed",
  "reviews-update": "Reviews and followers refreshed",
  list: "Enabled",
  unlist: "Disabled",
  delete: "Deleted",
};

const DONE_WORD: Record<CrenupAction, string> = {
  create: "created",
  "google-update": "refreshed",
  "reviews-update": "refreshed",
  enrich: "sent to rebuild",
  list: "enabled",
  unlist: "disabled",
  delete: "deleted",
};

/** The run in one line: "12 places refreshed · 1 failed". */
export function runSummary(action: CrenupAction, rows: Record<string, BatchRow>): string {
  const count = (state: BatchRow["state"]) => Object.values(rows).filter((r) => r.state === state).length;
  const done = count("ok") + count("enriching");
  const parts = [`${placesWord(done)} ${DONE_WORD[action]}`];
  if (count("existed") > 0) parts.push(`${count("existed")} already on Mesita`);
  if (count("refused") > 0) parts.push(`${count("refused")} skipped`);
  if (count("error") > 0) parts.push(`${count("error")} failed`);
  if (count("unknown") > 0) parts.push(`${count("unknown")} unknown, check before retrying`);
  return parts.join(" · ");
}
