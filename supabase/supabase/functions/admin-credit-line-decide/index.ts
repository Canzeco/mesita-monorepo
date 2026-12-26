// Supabase Edge Function — admin-credit-line-decide
//
// MESITA-5409, MESITA-7407: Admin › Revisions › Approvals. Approve or reject a
// pending balance limit request, under the row lock (admin_decide_credit_line).
// Approving needs no Stripe: the limit goes live here when Stripe already
// takes payments, else as soon as it does (_shared/business/credit-line-go-live.ts),
// at that day's rate. Reject needs a note, the reason the place reads
// (MESITA-5550); the limit the place already has stays. Nobody ends a limit:
// it only grows until the Commerce account is terminated. super_admins only.
//
// Both then email the owner (MESITA-6621, _shared/admin/credit-line-notify.ts):
// dormant until EMAIL_API_KEY and EMAIL_FROM are set, and a failed send never
// changes the answer below.
//
// MESITA-7712: a decision names the capacity it decides, `kind`: "standard"
// (the balance limit; also what a body with no kind means) or "special"
// (Mesita Capital). A line of the other kind is refused, kind_mismatch, and
// nothing is written; only the decided kind's line is put live.
//
// Body: { line_id, action: "approve" | "reject", note?: string (≤ 500;
//   required for reject), kind?: "standard" | "special" }
// Response: { ok: true, live }   (live: the limit is live now)
// Errors: bad_request 400 · not_found 404 · not_pending 409 (status) ·
//   currency_mismatch 409 · commerce_account_terminated 409 ·
//   needs_guarantor 409 (approve) · note_required 400 ·
//   kind_mismatch 409 (kind: the line's own)
//
// Example request:
//   { "line_id": "0b6f6a52-3f0e-4c58-9a57-6f1f0f1d2c11", "action": "approve", "kind": "special" }
// Example response:
//   { "ok": true, "live": false }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { decideCreditLine } from "../_shared/admin/credit-line-decide.ts";

serveJson("admin-credit-line-decide", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await decideCreditLine(ctx.admin, ctx.user, bodyRes.body);
});
