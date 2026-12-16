// A guest says a place closed (MESITA-7097). A report switches nothing off:
// it lists the place in Admin › Reports and in Credit Lines › Closures, where
// staff check, then close the place (admin_close_place answers its reports) or
// answer "Still open" (resolveStillOpen, _shared/reports/reports.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sendReport } from "../reports/reports.ts";
import { readPlaces } from "./place-read.ts";
import { isPlaceDeleted } from "./place-state.ts";

type ReportResult = { ok: true } | { ok: false; code: "not_found" | "too_many_reports" | "failed"; detail?: string };

/** One waiting report per guest and place: a second one is the first. */
export async function reportPlaceClosed(admin: SupabaseClient, consumerId: string, placeId: string): Promise<ReportResult> {
  const place = await readPlaces(admin, "id, state:status").eq("id", placeId).maybeSingle();
  if (place.error) return { ok: false, code: "failed", detail: `places: ${place.error.message}` };
  if (!place.data || isPlaceDeleted((place.data as unknown as { state: string }).state)) return { ok: false, code: "not_found" };
  return await sendReport(admin, { category: "place_closed", sender: "guest", consumer_id: consumerId, place_id: placeId });
}
