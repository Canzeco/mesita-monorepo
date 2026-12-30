// Supabase Edge Function — admin-payouts-get
//
// MESITA-7133: Admin › Refunds. Everyone Mesita owes a Refund to, each row in
// the section it stands in, what is ready per currency, and what the refunds'
// own Stripe account holds. Reads with the `global_payouts` flag off: `money`
// then says why nothing can be paid. Never a bank detail. super_admins only.
// The work is _shared/admin/payouts-list.ts.
//
// Body:     { page: "refunds" }
// Response: { ok: true, page, test_mode,
//             money: { open: true, available_usd_cents: number | null (Stripe did not answer) }
//                  | { open: false, why: "not_available" (the flag) | "stripe_off" | "not_set_up" },
//             ready: [{ currency, people, cents }],
//             needs_usd_cents, rate_date, short_usd_cents: number | null,
//             paid_count, rows: PayoutListRow[] (the newest 100 paid) }
// Errors:   bad_request 400 · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listPayouts } from "../_shared/admin/payouts-list.ts";
import { payoutDeps } from "../_shared/payouts/payee.ts";

serveJson("admin-payouts-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  if (bodyRes.body.page !== "refunds") return json({ ok: false, code: "bad_request", error: "page must be refunds" }, 400);
  try {
    return await listPayouts(payoutDeps(ctx.admin));
  } catch (err) {
    return failWithRequestId("admin-payouts-get", "Couldn't read the payouts. Try again.", err);
  }
});
