// The one create-place flow behind admin-place-create,
// business-place-create and consumer-place-create (MESITA-5448).
// Each caller keeps its own door; its gates, audit and reply come in as options.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import {
  createMinimalPlace,
  type CreatePlaceOutcome,
  existingFromDuplicate,
  findPlaceByGooglePlaceId,
  openedExistingPlace,
  PLACE_NOT_LISTED_CODE,
  placeNotListedBody,
} from "./create-place.ts";
import { isPlaceListed } from "./place-state.ts";
import { type PlaceOpenRecord, recordPlaceOpen } from "./place-open-events.ts";

/** One place_open_events line for this open (business, consumer). */
export type OpenLog = (rec: Omit<PlaceOpenRecord, "googlePlaceId" | "consumerId" | "caller">) => Promise<unknown>;

export function openLog(admin: SupabaseClient, googlePlaceId: string, consumerId: string, caller: string): OpenLog {
  return (rec) =>
    recordPlaceOpen(admin, {
      googlePlaceId,
      consumerId,
      caller,
      ...rec,
    });
}

export const placeIdOf = (row: unknown): string | null => {
  const id = (row as { id?: unknown } | null)?.id;
  return typeof id === "string" ? id : null;
};

export type CreatedOk = Extract<CreatePlaceOutcome, { ok: true }>;

export type CreatePlaceOptions<S> = {
  callerName: string;
  /** Get-or-create (business, consumer): a held google_place_id answers 200
   *  before any gate. "background" writes the existing line after the answer
   *  leaves (consumer, MESITA-3029); "await" writes it first (business).
   *  Absent (admin): no lookup, and a lost race is createMinimalPlace's answer. */
  lookup?: "await" | "background";
  /** The place_open_events writer; with it every outcome leaves one line. */
  log?: OpenLog;
  /** The caller's gates, before any Google spend. A Response refuses. */
  gate: () => Promise<Response | S>;
  /** The consumer app's minimum Google reviews, from the gate's config. */
  minGoogleReviews?: (state: S) => number;
  /** A failed create's extra audit (admin: the operator event). */
  onFailed?: (created: Extract<CreatePlaceOutcome, { ok: false }>) => Promise<void>;
  /** MESITA-5896: the add did not happen: the place's verdict refused it
   *  (createMinimalPlace's 422: too few reviews, a category not on Mesita,
   *  permanently closed), it failed with a server status (500 and up), or it
   *  lost the race to a concurrent open (MESITA-6182). Nothing was added: the
   *  consumer and Business doors give the add's slots back. */
  onVerdictRefused?: (state: S) => Promise<void>;
  /** After the created line: the caller's side effects and its 201. */
  reply: (created: CreatedOk, state: S) => Promise<Response>;
};

export async function handleCreatePlace<S>(
  deps: { admin: SupabaseClient },
  input: { googlePlaceId: string },
  options: CreatePlaceOptions<S>,
): Promise<Response> {
  const { admin } = deps;
  const { googlePlaceId } = input;
  const log = options.log;

  // Get: a place Mesita holds opens without spending quota or Google money.
  if (options.lookup) {
    const existing = await findPlaceByGooglePlaceId(admin, googlePlaceId);
    if (existing && !isPlaceListed(existing.state)) {
      // Paused or archived: not opened as existing (MESITA-6182).
      const answer = log!({ outcome: "refused", placeId: placeIdOf(existing), code: "place_not_listed" });
      if (options.lookup === "background") runInBackground(answer);
      else await answer;
      return json(placeNotListedBody(existing), 409);
    }
    if (existing) {
      if (options.lookup === "background") {
        // The guest is waiting on this open; the audit line is written after
        // the answer leaves (MESITA-3029).
        runInBackground(log!({ outcome: "existing", placeId: placeIdOf(existing) }));
      } else {
        await log!({ outcome: "existing", placeId: placeIdOf(existing) });
      }
      return json(openedExistingPlace(existing), 200);
    }
  }

  const state = await options.gate();
  if (state instanceof Response) return state;

  const minGoogleReviews = options.minGoogleReviews?.(state);
  const created = await createMinimalPlace({
    admin,
    callerName: options.callerName,
    googlePlaceId,
    ...(minGoogleReviews !== undefined ? { minGoogleReviews } : {}),
  });
  if (!created.ok) {
    if (log) {
      // Lost the unique-index race to a concurrent open: that row is the answer.
      const raced = existingFromDuplicate(created);
      if (raced && !isPlaceListed(raced.state)) {
        await log({ outcome: "refused", placeId: placeIdOf(raced), code: "place_not_listed" });
        if (options.onVerdictRefused) await options.onVerdictRefused(state);
        return json(placeNotListedBody(raced), 409);
      }
      if (raced) {
        await log({ outcome: "existing", placeId: placeIdOf(raced), code: "raced" });
        if (options.onVerdictRefused) await options.onVerdictRefused(state);
        return json(openedExistingPlace(raced), 200);
      }
      await log({ outcome: "failed", code: `status_${created.status}` });
    }
    if (options.onFailed) await options.onFailed(created);
    const notListed = created.status === 409 &&
      (created.body as { code?: unknown } | undefined)?.code === PLACE_NOT_LISTED_CODE;
    if ((created.status === 422 || created.status >= 500 || notListed) && options.onVerdictRefused) await options.onVerdictRefused(state);
    return json(created.body, created.status);
  }

  if (log) await log({ outcome: "created", placeId: placeIdOf(created.place) });
  return options.reply(created, state);
}
