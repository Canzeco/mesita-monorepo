// The reset's two halves — the DB wipe through admin_reset_database(), then a
// budgeted storage purge — served by admin-web-reset-database (moved out of
// its index.ts, MESITA-5448). The guards before it stay in the index.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { purgeStorageObjects } from "./storage-purge.ts";

export async function resetDatabase(admin: SupabaseClient, input: { storageOnly: boolean }): Promise<Response> {
  // --- Delegate the DB wipe to the locked-down SQL function. ---
  // Skipped on a continuation: the tables are already empty, and re-running
  // the wipe would delete anything the operator created since.
  let result: Record<string, unknown> = {};
  if (!input.storageOnly) {
    const { data, error } = await admin.rpc("admin_reset_database");
    if (error) {
      return json({ ok: false, error: `reset_failed: ${error.message}` }, 500);
    }
    result = (data ?? {}) as Record<string, unknown>;
    // MESITA-3590: the SQL function refuses (and changes nothing) while
    // money is open or a Stripe row is live. Nothing was wiped, so the
    // storage purge must not run either: the files still belong to rows.
    if (result.ok === false) {
      return json({
        ok: false,
        code: "reset_refused",
        error: "Reset refused: money is open or a Stripe row is live.",
        result,
      }, 409);
    }
  }

  // --- Then collect the media the wipe orphaned, for one budget's worth. ---
  const purge = await purgeStorageObjects(admin);
  if (purge.error) {
    console.error("[admin-web-reset-database] storage_purge:", purge.error);
  }

  return json({
    ok: true,
    result: {
      ...result,
      purged_storage_objects: purge.purged,
      remaining_storage_objects: purge.remaining,
      storage_done: purge.done,
      storage_purge_error: purge.error,
    },
  });
}
