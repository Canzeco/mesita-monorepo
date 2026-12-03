// Supabase Edge Function — admin-web-reset-database
//
// DESTRUCTIVE. Empties the environment: every operational table in `public`,
// every auth.users row that isn't a super-admin, and every object in the
// storage buckets. Survivors are DATA in public.admin_reset_preserve
// (read at run time by admin_reset_database) — today: super_admins + their
// auth accounts, the app_config admin-config singleton (Enricher / Memo /
// Discovery / Reservations / Models / Agents), consumer_code_counter, and the
// three place vocabularies (place_categories, place_families, place_tags),
// which the SQL function re-seeds after the wipe.
//
// Three guards before anything runs:
//   1. Caller's JWT email must be in public.super_admins.
//   2. Body must carry { confirm: "RESET" } — a typed phrase so a stray
//      click or replayed request can't trigger a wipe.
//   3. In SQL: an EMPTY public.super_admins refuses the wipe outright. The
//      auth.users delete is keyed on that table, so an empty one deletes every
//      account including the operator's, and nothing can re-grant admin
//      afterwards because granting runs through checkSuperAdmin (MESITA-1192).
//   4. In SQL (MESITA-3590, MESITA-4995): open LIVE money (a payment, purchase,
//      Premier Upgrade purchase, tab or waiter's charge not yet
//      final, and livemode) or any live Stripe row refuses the wipe. Test-mode
//      money does not. The result lists what blocks it and this EF answers
//      409 without purging files.
//      A wipe returns the test-mode Stripe ids it leaves behind
//      (stripe_left_behind) and deletes auth.flow_state rows of gone users.
//
// The DB half lives in the public.admin_reset_database() SQL function
// (security definer, service-role only), which discovers the tables to
// truncate at run time rather than from a hand-kept list.
//
// Storage: purged HERE, not in SQL. Deleting storage.objects rows over SQL
// removes the metadata and strands the underlying file, so the purge has to
// go through the Storage API — see _shared/storage-purge.ts. It runs AFTER
// the DB wipe commits: that way a storage failure leaves recoverable orphans
// (re-run the reset) instead of live rows pointing at deleted images.
//
// ONE CALL IS NOT THE WHOLE JOB. The DB wipe is a single fast statement, but
// the purge is thousands of HTTP deletes — more than the caller's request
// budget allows, and growing with the catalog. So the purge runs to a time
// budget and reports what's left:
//
//   { confirm: "RESET" }                     wipe the DB, then purge a slice
//   { confirm: "RESET", storageOnly: true }  purge the next slice
//
// The caller repeats the second form until `storage_done`. Resuming is safe
// by construction: the lister only ever returns objects that are still there,
// so a continuation can't double-delete or skip. `storageOnly` never touches
// the DB, so a stuck purge can also be drained later without re-wiping.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { purgeStorageObjects } from "../_shared/admin/storage-purge.ts";

type Body = { confirm?: string; storageOnly?: boolean };

const CONFIRM_PHRASE = "RESET";

serveJson("admin-web-reset-database", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx; // Guard 1: the super_admins gate.

  // --- Guard 2: typed confirmation phrase. ---
  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (body.confirm !== CONFIRM_PHRASE) {
    return json(
      { ok: false, error: `confirm must equal "${CONFIRM_PHRASE}"` },
      400,
    );
  }

  // --- Delegate the DB wipe to the locked-down SQL function. ---
  // Skipped on a continuation: the tables are already empty, and re-running
  // the wipe would delete anything the operator created since.
  let result: Record<string, unknown> = {};
  if (!body.storageOnly) {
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
});
