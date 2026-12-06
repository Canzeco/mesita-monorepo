// Supabase Edge Function — admin-database-reset
//
// DESTRUCTIVE. Empties the environment: every operational table in `public`,
// every auth.users row that isn't a super-admin, and every object in the
// storage buckets. Survivors are DATA in public.admin_reset_preserve
// (read at run time by admin_reset_database) — today: super_admins + their
// auth accounts, the app_config admin-config singleton (Enricher / Memo /
// Discovery / Reservations / Models / Agents) and the
// three place vocabularies (place_categories, place_families, place_tags),
// which the SQL function re-seeds after the wipe. Guest codes restart at 0.
//
// Four guards before anything runs:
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
// go through the Storage API — see _shared/admin/storage-purge.ts. It runs AFTER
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
// so a continuation can't double-delete or skip. `storageOnly` never writes
// the DB, so a stuck purge can also be drained later without re-wiping.
//
// But `storageOnly` purges EVERY stored file, so it runs only as the
// continuation of a finished wipe (MESITA-5966): a read-only check first
// refuses with 409 reset_refused while open live money, a live Stripe row, or
// any row in a table that owns files or money (places, place_media_assets,
// the money tables) is still there. A read error refuses too (500).
//
//   { status: true }                         read only: is a purge unfinished?
//
// Every wipe and files-only purge is logged with its actor, and a row lands in
// public.admin_reset_history after it (MESITA-6173); the table survives resets.
//
// The status read (MESITA-6015) needs no phrase: it writes nothing. It answers
// { database_empty, remaining_storage_objects, purge_unfinished }, so the page
// offers "Finish clearing files" after a reload instead of another full reset.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { resetDatabase } from "../_shared/admin/reset-database.ts";
import { resetStatus } from "../_shared/admin/reset-status.ts";

type Body = { confirm?: unknown; storageOnly?: unknown; status?: unknown };

const CONFIRM_PHRASE = "RESET";

serveJson("admin-database-reset", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx; // Guard 1: the super_admins gate.

  // --- Guard 2: typed confirmation phrase. ---
  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (body.status === true) return await resetStatus(admin);
  if (body.confirm !== CONFIRM_PHRASE) {
    return json(
      { ok: false, error: `confirm must equal "${CONFIRM_PHRASE}"` },
      400,
    );
  }

  return await resetDatabase(admin, {
    storageOnly: body.storageOnly === true,
    actor: { id: user.id, email: user.emailLower ?? user.email ?? "" },
  });
});
