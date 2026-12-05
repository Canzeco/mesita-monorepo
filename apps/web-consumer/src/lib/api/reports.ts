// A guest's report on a place (MESITA-2684): the three dots on the place
// screen open Report, and Send stores it through consumer-place-report.
// Reports are guest feedback, append-only (MESITA-3024): every send is its own
// row, and admin reads them all on Activity › Feedback.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";

/** The reasons, in the sheet's order. The keys are the CHECK on
 *  place_reports.reason (supabase/.../_shared/places/place-reports.ts, which
 *  pins this list); each one's label and note prompt are the catalog's
 *  place.report.reason.<key> and place.report.prompt.<key> (MESITA-5923:
 *  the English copies here went unread). */
export const PLACE_REPORT_REASONS = [
  { key: "closed" },
  { key: "wrong_info" },
  { key: "wrong_links" },
  { key: "wrong_location" },
  { key: "inappropriate_photos" },
  { key: "duplicate" },
  { key: "other" },
] as const;

export type PlaceReportReason = (typeof PLACE_REPORT_REASONS)[number]["key"];

/** Something else says nothing without words: the EF refuses it blank. */
export const NOTE_REQUIRED: ReadonlySet<PlaceReportReason> = new Set(["other"]);

export const PLACE_REPORT_NOTE_MAX = 500;

export async function apiReportPlace(
  client: SupabaseClient,
  input: { placeId: string; reason: PlaceReportReason; note?: string },
): Promise<void> {
  const note = input.note?.trim();
  await invokeEF<Record<string, never>>(client, "consumer-place-report", {
    place_id: input.placeId,
    reason: input.reason,
    ...(note ? { note } : {}),
  });
}
