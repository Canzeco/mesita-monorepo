// admin-database-reset's read-only `{ status: true }` (MESITA-6015): whether a
// reset's file purge is unfinished, so Admin › Database offers "Finish
// clearing files" after a reload instead of another full reset.
//
// An unfinished purge is stored files left over with nothing to own them: no
// place (photos, menus, stories) and no guest (avatars), which is what a
// finished wipe leaves. A live environment has places, so its files never
// read as leftovers. Nothing here writes; the purge itself stays behind the
// typed phrase. It assumes every bucket outside PRESERVED_BUCKETS (empty today)
// holds place or guest files: a bucket of other files on an emptied
// environment also reads as leftovers, and "Finish clearing files" then
// clears it as a reset would.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { PRESERVED_BUCKETS } from "./storage-purge.ts";

/** The tables every stored file hangs off. Empty both, and every file is an orphan. */
const OWNER_TABLES = ["places", "consumers"] as const;

export async function resetStatus(admin: SupabaseClient): Promise<Response> {
  const owners = await Promise.all(
    OWNER_TABLES.map((t) => admin.from(t).select("id", { count: "exact", head: true })),
  );
  const failed = owners.find((r) => r.error);
  if (failed?.error) return json({ ok: false, error: `reset_status: ${failed.error.message}` }, 500);
  const databaseEmpty = owners.every((r) => (r.count ?? 0) === 0);

  const { data, error } = await admin.rpc("admin_reset_storage_count", { p_keep_buckets: PRESERVED_BUCKETS });
  if (error) return json({ ok: false, error: `reset_status: ${error.message}` }, 500);
  const remaining = Number(data ?? 0);

  return json({
    ok: true,
    status: {
      database_empty: databaseEmpty,
      remaining_storage_objects: remaining,
      purge_unfinished: databaseEmpty && remaining > 0,
    },
  });
}
