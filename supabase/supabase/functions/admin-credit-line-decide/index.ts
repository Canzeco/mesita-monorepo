// Supabase Edge Function — admin-credit-line-decide
//
// MESITA-5409: Admin › Manage › Credit lines. Approve or reject a pending
// line, or end an approved one, under the row lock (admin_decide_credit_line).
// Approve re-checks that the place's Stripe account charges in the line's
// mode and that the place's currency is the line's. MESITA-6751: an approved
// line is live only once the owner accepts it (business-credit-line-accept),
// which fixes its local amount at that day's rate; until then it adds
// nothing, and End withdraws an approval the owner never accepted. Reject needs a note, the reason the place reads
// (MESITA-5550). End needs a note; the limit drops at once and new sales
// above it are refused (credit already sold stays honoured). super_admins only.
//
// Approve and reject then email the owner (MESITA-6621,
// _shared/admin/credit-line-notify.ts): dormant until EMAIL_API_KEY and
// EMAIL_FROM are set, and a failed send never changes the answer below.
//
// Body: { line_id, action: "approve" | "reject" | "end", note?: string (≤ 500;
//   required for reject and end) }
// Response: { ok: true, limit_before_cents, limit_after_cents }
// Errors: bad_request 400 · not_found 404 · not_pending 409 (status) ·
//   not_approved 409 (status) · currency_mismatch 409 · stripe_not_charging
//   409 · commerce_account_terminated 409 · needs_guarantor 409 (approve) · note_required 400

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { COMMERCE_ACCOUNT_TERMINATED, type CreditLineErrorCode, creditLineError, NEEDS_GUARANTOR } from "../_shared/business/credit-lines.ts";
import { notifyCreditLineDecision } from "../_shared/admin/credit-line-notify.ts";

const ACTIONS = new Set(["approve", "reject", "end"]);
const MESSAGES: Partial<Record<CreditLineErrorCode, string>> = {
  bad_request: "action must be approve, reject or end, and a note at most 500 characters",
  not_found: "No such credit line",
  not_pending: "Only a pending request can be approved or rejected",
  not_approved: "Only a live credit line can be ended",
  currency_mismatch: "The place's currency is no longer the line's",
  stripe_not_charging: "The place's Stripe account does not charge in this mode",
  commerce_account_terminated: COMMERCE_ACCOUNT_TERMINATED,
  needs_guarantor: NEEDS_GUARANTOR,
};

serveJson("admin-credit-line-decide", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { line_id: lineId, action, note } = bodyRes.body;
  if (!isUuid(lineId) || typeof action !== "string" || !ACTIONS.has(action) || (note !== undefined && note !== null && typeof note !== "string")) {
    return creditLineError("bad_request", MESSAGES.bad_request!);
  }
  const { data, error } = await ctx.admin.rpc("admin_decide_credit_line", {
    p_line_id: lineId, p_action: action, p_note: typeof note === "string" ? note : null, p_admin: ctx.user.id,
  });
  if (error) return json({ ok: false, error: `admin_decide_credit_line: ${error.message}` }, 500);
  const res = (data ?? {}) as { ok?: boolean; code?: CreditLineErrorCode; [k: string]: unknown };
  if (!res.ok) {
    if (res.code === "note_required") {
      return creditLineError("note_required", action === "reject" ? "Write a note saying why the request is rejected" : "Write a note saying why the line ends");
    }
    const code = res.code && MESSAGES[res.code] ? res.code : "bad_request";
    const { ok: _ok, code: _code, ...extra } = res;
    return creditLineError(code, MESSAGES[code]!, extra);
  }
  console.log("[admin-credit-line-decide]", JSON.stringify({ line_id: lineId, action, by: ctx.user.id, before: res.limit_before_cents, after: res.limit_after_cents }));
  if (action !== "end") await notifyCreditLineDecision(ctx.admin, lineId).catch(() => undefined);
  return json({ ok: true, limit_before_cents: res.limit_before_cents, limit_after_cents: res.limit_after_cents });
});
