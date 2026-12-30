// Supabase Edge Function — admin-payouts-pay
//
// MESITA-7133: staff press Pay on one or several rows of Admin › Refunds. Each
// row is paid by itself, in order, through payRefund, and has its own
// answer: one that fails never stops the rest. Dark behind the `global_payouts`
// flag. super_admins only; every press is logged with who
// pressed it. The work is _shared/admin/payouts-pay.ts.
//
// Body:     { page: "refunds", rows: [{ request_id, refund_id, expected_cents }] }
//           1 to 10 rows. request_id: one press on one row; the same id again
//           never pays twice. expected_cents: what the admin confirmed; the
//           amount paid is the row's own, and another one is refused.
// Response: { ok: true, results: [{ request_id, ok, code, amount_cents,
//             payout_id, failure_code, payable_at }] }, in the rows' order.
//           code: payRefund's refusals, `changed` with the
//           new amount_cents, or `failed` (unknown: send the same id again).
// Errors:   bad_request 400 · not_available 404 (the flag)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { payPayouts } from "../_shared/admin/payouts-pay.ts";
import { payoutDeps } from "../_shared/payouts/payee.ts";

serveJson("admin-payouts-pay", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await payPayouts(payoutDeps(ctx.admin), ctx.user.id, bodyRes.body);
});
