// Supabase Edge Function — admin-credit-line-grant
//
// MESITA-5409: Admin › Manage › Credit lines "Grant credit line", the escape
// hatch: an approved line of any amount in the place's own currency, written
// in the same table so the chain and limit rules hold (fx_source manual, no
// US$, no rate). Note required. It copies the fee terms of the place's newest
// signed line and never moves the place's fee. In this server's Stripe mode.
// super_admins only.
//
// MESITA-7712: `kind` names the capacity granted: "standard" (the balance
// limit; also what a body with no kind means) or "special" (Special
// capacity). The two limits answered are that kind's; the other never moves.
//
// Body: { place_id, local_cents: integer > 0, note: string (1–500),
//         kind?: "standard" | "special" }
// Response: { ok: true, kind, line_id, limit_before_cents, limit_after_cents }
// Errors: bad_request 400 · bad_amount 400 · note_required 400 ·
// not_found 404 · commerce_account_terminated 409 · needs_guarantor 409
//
// Example request:
//   { "place_id": "5d1c1f0e-8a4b-4a0e-9d55-2f6f3b1a7c90", "local_cents": 5000000, "note": "Agreed with the owner by phone", "kind": "special" }
// Example response:
//   { "ok": true, "kind": "special", "line_id": "7a2e9d3c-1b4f-4e6a-8c0d-9f5b2a1e3d47", "limit_before_cents": 0, "limit_after_cents": 5000000 }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { BAD_KIND_SENTENCE, COMMERCE_ACCOUNT_TERMINATED, creditLineError, NEEDS_GUARANTOR, parseCapacityKind } from "../_shared/business/credit-lines.ts";

serveJson("admin-credit-line-grant", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, local_cents: cents, note } = bodyRes.body;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  if (typeof cents !== "number" || !Number.isInteger(cents) || cents <= 0) {
    return creditLineError("bad_amount", "The amount must be a whole number of cents above zero");
  }
  if (typeof note !== "string" || !note.trim() || note.trim().length > 500) {
    return creditLineError("note_required", "Write a note (up to 500 characters) saying why");
  }
  const kind = parseCapacityKind(bodyRes.body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);
  const { data, error } = await ctx.admin.rpc("admin_grant_credit_line", {
    p_place_id: placeId, p_livemode: paymentsLivemode(), p_local_cents: cents, p_note: note.trim(),
    p_admin: ctx.user.id, p_admin_email: ctx.user.email, p_kind: kind,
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
  console.log("[admin-credit-line-grant]", JSON.stringify({ place_id: placeId, line_id: res.line_id, local_cents: cents, kind, by: ctx.user.id }));
  return json({ ok: true, kind, line_id: res.line_id, limit_before_cents: res.limit_before_cents, limit_after_cents: res.limit_after_cents });
});
