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
// (Future Sales capacity). A line of the other kind is refused, kind_mismatch, and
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
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { BAD_KIND_SENTENCE, COMMERCE_ACCOUNT_TERMINATED, type CreditLineErrorCode, creditLineError, KIND_MISMATCH, NEEDS_GUARANTOR, parseCapacityKind } from "../_shared/business/credit-lines.ts";
import { putApprovedLimitLive } from "../_shared/business/credit-line-go-live.ts";
import { notifyCreditLineDecision } from "../_shared/admin/credit-line-notify.ts";

const ACTIONS = new Set(["approve", "reject"]);
const MESSAGES: Partial<Record<CreditLineErrorCode, string>> = {
  bad_request: "action must be approve or reject, and a note at most 500 characters",
  not_found: "No such request",
  not_pending: "Only a pending request can be approved or rejected",
  currency_mismatch: "The place's currency is no longer the request's",
  commerce_account_terminated: COMMERCE_ACCOUNT_TERMINATED,
  needs_guarantor: NEEDS_GUARANTOR,
  kind_mismatch: KIND_MISMATCH,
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
  const kind = parseCapacityKind(bodyRes.body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);
  const { data, error } = await ctx.admin.rpc("admin_decide_credit_line", {
    p_line_id: lineId, p_action: action, p_note: typeof note === "string" ? note : null, p_admin: ctx.user.id, p_kind: kind,
  });
  if (error) return json({ ok: false, error: `admin_decide_credit_line: ${error.message}` }, 500);
  const res = (data ?? {}) as { ok?: boolean; code?: CreditLineErrorCode; [k: string]: unknown };
  if (!res.ok) {
    if (res.code === "note_required") {
      return creditLineError("note_required", "Write a note saying why the request is rejected");
    }
    const code = res.code && MESSAGES[res.code] ? res.code : "bad_request";
    const { ok: _ok, code: _code, ...extra } = res;
    return creditLineError(code, MESSAGES[code]!, extra);
  }
  console.log("[admin-credit-line-decide]", JSON.stringify({ line_id: lineId, action, kind, by: ctx.user.id }));
  // The approval has landed whatever happens next: a limit that could not go
  // live here does on account.updated or on the next Payments page read.
  const live = action === "approve" && typeof res.place_id === "string" &&
    await putApprovedLimitLive(ctx.admin, res.place_id, { kind }).catch((err) => {
      console.error("[admin-credit-line-decide]", err instanceof Error ? err.message : String(err));
      return false;
    });
  await notifyCreditLineDecision(ctx.admin, lineId).catch(() => undefined);
  return json({ ok: true, live });
});
