// Supabase Edge Function — cron-bills-sweep (internal)
//
// MESITA-5720: no visit ticket stays open past its clock for more than a
// minute. pg_cron calls it every minute (job `sweep-bills`); one tick ends
// every ticket past its ten minutes (by the timer) and every ticket whose side
// went silent on its turn (as that side leaving), through the one door that
// ends a ticket (sweep-cron.ts → pay_bill_end). It moves no money of its own
// and asks Stripe nothing: a paid bill and one whose payment is going through
// are refused by that door.
//
// A sweep that failed answers 500, so the cron log shows it; the next tick
// sweeps again.
//
// Kill switch: select cron.unschedule('sweep-bills');
//
// Body: {}
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { runBillsSweep } from "../_shared/bills/sweep-cron.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("cron-bills-sweep", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;

  const report = await runBillsSweep({ admin: ctx.admin, livemode: paymentsLivemode(), now: () => Date.now() });
  console.log("[cron-bills-sweep]", JSON.stringify(report));
  if (report.errors.length > 0) return json({ ok: false, code: "sweep_failed", ...report }, 500);
  return json({ ok: true, ...report });
});
