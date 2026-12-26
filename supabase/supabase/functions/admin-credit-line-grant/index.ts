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
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { grantCreditLine } from "../_shared/admin/credit-line-decide.ts";

serveJson("admin-credit-line-grant", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await grantCreditLine(ctx.admin, ctx.user, bodyRes.body);
});
