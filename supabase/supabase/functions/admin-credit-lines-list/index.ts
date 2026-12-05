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
// Body: { status?: "pending" }  pending = the badge's read: the summary only
// Response: { ok: true, test_mode, pending: { count, oldest_signed_at },
//             lines?: [...], places?: [{ place_id, place_name, currency, limit_cents, outstanding_cents,
//             offers: { vouchers_off, pay_off, by_email, at, note },
//             closed: { at, by_email, note } | null }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listCreditLines } from "../_shared/admin/credit-lines-list.ts";

serveJson("admin-credit-lines-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<Record<string, unknown>>(req, {});
  return await listCreditLines(ctx.admin, { pendingOnly: body.status === "pending" });
});
