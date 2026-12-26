// Admin › Revisions › Approvals and "Grant capacity": the two doors that move a
// place's capacity by staff hand, served by admin-credit-line-decide and
// admin-credit-line-grant (moved out of their index.ts, MESITA-7831). Each
// door's contract (body, response, errors) is in its index.ts header.
//
// decideCreditLine: approve or reject a pending request under the row lock
// (admin_decide_credit_line), then put an approved limit live when Stripe
// already takes payments (credit-line-go-live.ts), then email the owner
// (credit-line-notify.ts). In that order: the approval has landed whatever
// the two later steps do, and neither changes the answer.
//
// grantCreditLine: an approved line of any amount in the place's own currency
// (admin_grant_credit_line), in this server's Stripe mode, with a note.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { BAD_KIND_SENTENCE, COMMERCE_ACCOUNT_TERMINATED, type CreditLineErrorCode, creditLineError, KIND_MISMATCH, NEEDS_GUARANTOR, parseCapacityKind } from "../business/credit-lines.ts";
import { putApprovedLimitLive } from "../business/credit-line-go-live.ts";
import { notifyCreditLineDecision } from "./credit-line-notify.ts";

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

/** admin-credit-line-decide: the body as the door read it, the super admin who decides. */
export async function decideCreditLine(admin: SupabaseClient, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  const { line_id: lineId, action, note } = body;
  if (!isUuid(lineId) || typeof action !== "string" || !ACTIONS.has(action) || (note !== undefined && note !== null && typeof note !== "string")) {
    return creditLineError("bad_request", MESSAGES.bad_request!);
  }
  const kind = parseCapacityKind(body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);
  const { data, error } = await admin.rpc("admin_decide_credit_line", {
    p_line_id: lineId, p_action: action, p_note: typeof note === "string" ? note : null, p_admin: user.id, p_kind: kind,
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
  console.log("[admin-credit-line-decide]", JSON.stringify({ line_id: lineId, action, kind, by: user.id }));
  // The approval has landed whatever happens next: a limit that could not go
  // live here does on account.updated or on the next Payments page read.
  const live = action === "approve" && typeof res.place_id === "string" &&
    await putApprovedLimitLive(admin, res.place_id, { kind }).catch((err) => {
      console.error("[admin-credit-line-decide]", errorMessage(err));
      return false;
    });
  await notifyCreditLineDecision(admin, lineId).catch(() => undefined);
  return json({ ok: true, live });
}

/** admin-credit-line-grant: the body as the door read it, the super admin who grants. */
export async function grantCreditLine(admin: SupabaseClient, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  const { place_id: placeId, local_cents: cents, note } = body;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  if (typeof cents !== "number" || !Number.isInteger(cents) || cents <= 0) {
    return creditLineError("bad_amount", "The amount must be a whole number of cents above zero");
  }
  if (typeof note !== "string" || !note.trim() || note.trim().length > 500) {
    return creditLineError("note_required", "Write a note (up to 500 characters) saying why");
  }
  const kind = parseCapacityKind(body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);
  const { data, error } = await admin.rpc("admin_grant_credit_line", {
    p_place_id: placeId, p_livemode: paymentsLivemode(), p_local_cents: cents, p_note: note.trim(),
    p_admin: user.id, p_admin_email: user.email, p_kind: kind,
  });
  if (error) return json({ ok: false, error: `admin_grant_credit_line: ${error.message}` }, 500);
  const res = (data ?? {}) as { ok?: boolean; code?: string; line_id?: string; limit_before_cents?: number; limit_after_cents?: number };
  if (!res.ok) {
    if (res.code === "not_found") return creditLineError("not_found", "Place not found");
    if (res.code === "bad_amount") return creditLineError("bad_amount", "The amount is out of range");
    if (res.code === "note_required") return creditLineError("note_required", "Write a note (up to 500 characters) saying why");
    if (res.code === "commerce_account_terminated") return creditLineError("commerce_account_terminated", COMMERCE_ACCOUNT_TERMINATED);
    if (res.code === "needs_guarantor") return creditLineError("needs_guarantor", NEEDS_GUARANTOR);
    return creditLineError("bad_request", `The grant was refused (${res.code ?? "unknown"})`);
  }
  console.log("[admin-credit-line-grant]", JSON.stringify({ place_id: placeId, line_id: res.line_id, local_cents: cents, kind, by: user.id }));
  return json({ ok: true, kind, line_id: res.line_id, limit_before_cents: res.limit_before_cents, limit_after_cents: res.limit_after_cents });
}
