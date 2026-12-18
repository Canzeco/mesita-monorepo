// A guest reports a place (MESITA-7392): it closed for good, or something on it
// is wrong. A wrong one (place_problem) waits in Admin › Reports. A closed one
// (MESITA-7097) switches nothing off: it lists the place in Admin › Reports and in Commerce › Closures, where
// staff check, then close the place (admin_close_place answers its reports) or
// answer "Still open" (resolveStillOpen, _shared/reports/reports.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sendReport } from "../reports/reports.ts";
import { readPlaces } from "./place-read.ts";
import { isPlaceDeleted } from "./place-state.ts";

type ReportResult = { ok: true } | { ok: false; code: "not_found" | "too_many_reports" | "failed"; detail?: string };

/** What a guest can say is wrong with a place. */
export const PLACE_PROBLEMS = ["closed", "wrong_info", "wrong_photos", "other"] as const;
export type PlaceProblem = (typeof PLACE_PROBLEMS)[number];

/** Closed: one waiting report per guest and place, a second one is the first.
 *  Anything else stores every send. */
export async function reportPlace(
  admin: SupabaseClient,
  consumerId: string,
  placeId: string,
  problem: PlaceProblem,
  note: string | null,
): Promise<ReportResult> {
  const place = await readPlaces(admin, "id, state:status").eq("id", placeId).maybeSingle();
  if (place.error) return { ok: false, code: "failed", detail: `places: ${place.error.message}` };
  if (!place.data || isPlaceDeleted((place.data as unknown as { state: string }).state)) return { ok: false, code: "not_found" };
  return await sendReport(admin, {
    sender: "guest",
    consumer_id: consumerId,
    place_id: placeId,
    note,
    ...(problem === "closed" ? { category: "place_closed" } : { category: "place_problem", reason: problem }),
  });
}
