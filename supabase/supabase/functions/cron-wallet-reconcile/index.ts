// Supabase Edge Function — cron-wallet-reconcile (internal)
//
// MESITA-5413: the nightly money check. pg_cron calls it once a day (job
// `reconcile-wallet`, 09:00 UTC). It runs wallet_reconcile_run(), which runs
// its checks on the ledger and on the Stripe event tables (MESITA-5874:
// stripe_event_unfinished), each isolated, records one wallet_reconcile_runs
// row per check and upserts what it finds into wallet_reconcile_findings.
// Admin › Money issues shows open findings and any check that failed to run.
//
// A check that errors is never silent: the run row says so and this function
// answers 500, so the cron log shows the failure too.
//
// Body: {}
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";

type RunRow = { run_check: string; run_ok: boolean; run_found: number; run_error: string | null };

serveJson("cron-wallet-reconcile", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;

  const { data, error } = await ctx.admin.rpc("wallet_reconcile_run");
  if (error) {
    console.error("[cron-wallet-reconcile] rpc_failed", error.message);
    return json({ ok: false, code: "reconcile_failed", error: `wallet_reconcile_run: ${error.message}` }, 500);
  }
  const runs = (data ?? []) as RunRow[];
  const failed = runs.filter((r) => !r.run_ok);
  console.log("[cron-wallet-reconcile]", JSON.stringify(runs));
  if (failed.length > 0) {
    return json({ ok: false, code: "check_failed", failed: failed.map((r) => ({ check: r.run_check, error: r.run_error })), runs }, 500);
  }
  return json({ ok: true, runs });
});
