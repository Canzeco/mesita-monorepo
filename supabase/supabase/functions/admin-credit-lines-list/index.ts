// Supabase Edge Function — admin-credit-lines-list
//
// MESITA-5409: Admin › Manage › Credit lines, and its sidebar badge. Every
// credit line in this server's Stripe mode, pending first, each with its
// place's risk signals (account age, Stripe charging, current limit,
// outstanding, 30-day voucher sales, 90-day refunds and disputes) from one
// query (admin_credit_lines). Each line also names who decided and who ended
// it (decided_by_email, ended_by_email: null when the account is gone) and,
// while it is live, its used_cents and remaining_cents, the figures of
// place_credit_line_chain (MESITA-5690). Also the places Grant credit line
// can target: every place with a Stripe account (name, currency, limit,
// outstanding) and, for All places, Mesita's two switches on it as
// admin-place-offers-set stored them (MESITA-5724), and whether Mesita
// closed it, when, by whom and why (MESITA-5579, MESITA-5735). super_admins only.
//
// MESITA-7712: one kind a read. `kind` is "standard" (the balance limits;
// also what a body with no kind means) or "special" (Future Sales capacity): the
// lines, the count that waits and each line's limit_cents are that kind's.
// Each line carries its `kind`.
//
// Body: { status?: "pending", kind?: "standard" | "special" }
//   pending = the badge's read: the summary only
// Response: { ok: true, test_mode, kind, pending: { count, oldest_signed_at },
//             lines?: [{ id, kind, ... }], places?: [{ place_id, place_name, currency, limit_cents, outstanding_cents,
//             offers: { vouchers_off, pay_off, by_email, at, note },
//             closed: { at, by_email, note } | null }] }
// Errors: bad_request 400 (an unknown kind)
//
// Example request:
//   { "status": "pending", "kind": "special" }
// Example response:
//   { "ok": true, "test_mode": false, "kind": "special", "pending": { "count": 1, "oldest_signed_at": "2026-12-22T15:04:05Z" } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listCreditLines } from "../_shared/admin/credit-lines-list.ts";
import { BAD_KIND_SENTENCE, creditLineError, parseCapacityKind } from "../_shared/business/credit-lines.ts";

serveJson("admin-credit-lines-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const kind = parseCapacityKind(body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);
  return await listCreditLines(ctx.admin, { pendingOnly: body.status === "pending", kind });
});
