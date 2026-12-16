// Supabase Edge Function — admin-payout-cancel
//
// MESITA-7133: staff take back a payout that failed, so what it paid can be
// paid again. One on its way or paid is refused. Dark behind the
// `global_payouts` flag. super_admins only; logged with who pressed it.
//
// Body:     { payout_id }
// Response: { ok: true, already }   (already: it was canceled before)
// Errors:   bad_request 400 · not_available (the flag), not_found 404 ·
//           not_failed, or why Stripe did not cancel it 409 · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { cancelFailed } from "../_shared/admin/payouts-pay.ts";
import { payoutDeps } from "../_shared/payouts/payee.ts";

serveJson("admin-payout-cancel", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await cancelFailed(payoutDeps(ctx.admin), ctx.user.id, bodyRes.body);
  } catch (err) {
    return failWithRequestId("admin-payout-cancel", "Couldn't cancel it. Try again.", err);
  }
});
