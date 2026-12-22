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
// MESITA-7718: then the Special report (_shared/wallet/special-reconcile.ts),
// four read-only lists in the log and in the answer's `special`: Special
// purchases that ended without giving their credit back to an open advance
// (no_give_back), advances sold past their face after a late payment
// (over_face, with the amount over and the last purchase paid on it), each
// place's open total it is owed back of Mesita's share (share_return_owed),
// and Special purchases paid without Mesita's share (share_owed). A report
// that could not be read answers 500 special_report_failed, never an empty
// one. With no Special purchase and no advance all four are empty.
//
// Body: {}
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).
//
// Example request:
//   {}
// Example response:
//   { "ok": true, "runs": [{ "run_check": "purchase_credit_sum", "run_ok": true, "run_found": 0, "run_error": null }],
//     "special": { "no_give_back": [], "over_face": [],
//       "share_return_owed": [{ "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "currency": "mxn", "livemode": false, "purchases": 1, "owed_cents": 18000 }],
//       "share_owed": [], "capped": [] } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { type SpecialReport, specialReport, specialReportCounts } from "../_shared/wallet/special-reconcile.ts";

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
  // MESITA-7718: the Special report, whatever the checks above found.
  let special: SpecialReport;
  try {
    special = await specialReport(ctx.admin);
  } catch (err) {
    console.error("[cron-wallet-reconcile] special_report_failed", errorMessage(err));
    return json({ ok: false, code: "special_report_failed", error: errorMessage(err), runs }, 500);
  }
  console.log("[cron-wallet-reconcile] special", JSON.stringify({ counts: specialReportCounts(special), ...special }));
  if (failed.length > 0) {
    return json({ ok: false, code: "check_failed", failed: failed.map((r) => ({ check: r.run_check, error: r.run_error })), runs, special }, 500);
  }
  return json({ ok: true, runs, special });
});
