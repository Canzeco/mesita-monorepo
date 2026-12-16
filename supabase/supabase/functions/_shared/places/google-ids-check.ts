// The daily Google ID check (MESITA-7107): places whose ID nobody confirmed
// in six months, asked for the ID alone (Google's free Details read), so a
// place nobody views does not lose its listing. Google's advice is twelve
// months. A lost or changed ID goes through Fast Update, which repairs or
// flags it. Lost ones are searched again every 30 days.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { chunked } from "../core/postgrest.ts";
import { runGooglePlaceUpdate } from "./admin-google-place-update.ts";
import { probeGoogleId, writeGoogleCheck } from "./google-ids.ts";

const DAY_MS = 86_400_000;
const CONFIRM_DAYS = 180;
const RETRY_DAYS = 30;
const BATCH = 200;
const PARALLEL = 5;
/** Stop starting work here; the rest waits for tomorrow. */
const BUDGET_MS = 45_000;

export type GoogleIdsReport = { due: number; confirmed: number; repaired: number; waiting: number; failed: number };

export async function runGoogleIdsCheck(admin: SupabaseClient, apiKey: string, via: string, startMs = Date.now()): Promise<GoogleIdsReport> {
  const { data, error } = await admin.rpc("place_google_ids_due", {
    p_before: new Date(startMs - CONFIRM_DAYS * DAY_MS).toISOString(),
    p_retry_before: new Date(startMs - RETRY_DAYS * DAY_MS).toISOString(),
    p_limit: BATCH,
  });
  if (error) throw new Error(`place_google_ids_due: ${error.message}`);
  const due = (data ?? []) as { place_id: string; google_place_id: string }[];
  const report: GoogleIdsReport = { due: due.length, confirmed: 0, repaired: 0, waiting: 0, failed: 0 };
  for (const some of chunked(due, PARALLEL)) {
    if (Date.now() - startMs > BUDGET_MS) break;
    await Promise.all(some.map(async (row) => {
      const probe = await probeGoogleId(row.google_place_id, apiKey);
      if (probe.status === "error") {
        report.failed++;
        console.error("[google-ids-check]", row.place_id, probe.error);
        return;
      }
      if (probe.status === "ok" && probe.id === row.google_place_id) {
        await writeGoogleCheck(admin, { id: row.place_id, googlePlaceId: row.google_place_id });
        report.confirmed++;
        return;
      }
      const updated = await runGooglePlaceUpdate(admin, row.place_id, { via, searchAgain: true });
      if (updated.ok) report.repaired++;
      else if (updated.code === "google_id_gone" || updated.code === "google_id_taken") report.waiting++;
      else {
        report.failed++;
        console.error("[google-ids-check]", row.place_id, updated.error);
      }
    }));
  }
  return report;
}
