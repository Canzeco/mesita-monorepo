// A guest says a place closed (MESITA-7097). A report switches nothing off:
// it lists the place in Admin › Credit Lines › Closures, where staff check,
// then close the place (admin_close_place answers its reports) or dismiss
// them here. The one writer of place_closed_reports outside that function.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "./place-read.ts";
import { isPlaceDeleted } from "./place-state.ts";

/** Reports one guest may send in an hour, over every place. */
const HOURLY_CAP = 20;

type ReportResult = { ok: true } | { ok: false; code: "not_found" | "too_many_reports" | "failed"; detail?: string };

/** One waiting report per guest and place: a second one is the first. */
export async function reportPlaceClosed(
  admin: SupabaseClient,
  consumerId: string,
  placeId: string,
  nowMs: number = Date.now(),
): Promise<ReportResult> {
  const place = await readPlaces(admin, "id, state:status").eq("id", placeId).maybeSingle();
  if (place.error) return { ok: false, code: "failed", detail: `places: ${place.error.message}` };
  if (!place.data || isPlaceDeleted((place.data as unknown as { state: string }).state)) return { ok: false, code: "not_found" };
  const recent = await admin
    .from("place_closed_reports")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", consumerId)
    .gte("created_at", new Date(nowMs - 60 * 60_000).toISOString());
  if (recent.error) return { ok: false, code: "failed", detail: `report_count: ${recent.error.message}` };
  if ((recent.count ?? 0) >= HOURLY_CAP) return { ok: false, code: "too_many_reports" };
  const { error } = await admin.from("place_closed_reports").insert({ place_id: placeId, consumer_id: consumerId });
  if (error && error.code !== "23505") return { ok: false, code: "failed", detail: `insert: ${error.message}` };
  return { ok: true };
}

/** Staff checked: the place is still open. Answers how many reports it had. */
export async function dismissClosedReports(
  admin: SupabaseClient,
  adminId: string,
  placeId: string,
): Promise<{ ok: true; dismissed: number } | { ok: false; detail: string }> {
  const { data, error } = await admin
    .from("place_closed_reports")
    .update({ answered_at: new Date().toISOString(), answered_by: adminId, resolution: "still_open" })
    .eq("place_id", placeId)
    .is("answered_at", null)
    .select("id");
  return error ? { ok: false, detail: error.message } : { ok: true, dismissed: (data ?? []).length };
}
