// Supabase Edge Function — admin-web-list-credit-lines
//
// MESITA-5409: Admin › Manage › Credit lines, and its sidebar badge. Every
// credit line in this server's Stripe mode, pending first, each with its
// place's risk signals (account age, Stripe charging, current limit,
// outstanding, 30-day voucher sales, 90-day refunds and disputes) from one
// query (admin_credit_lines). Also the places Grant credit line can target:
// every place with a Stripe account (name, currency, limit, outstanding).
// super_admins only.
//
// Body: { status?: "pending" }  pending = the badge's read: the summary only
// Response: { ok: true, test_mode, pending: { count, oldest_signed_at },
//             lines?: [...], places?: [{ place_id, place_name, currency, limit_cents, outstanding_cents }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listCreditLines } from "../_shared/admin/credit-lines-list.ts";

serveJson("admin-web-list-credit-lines", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<Record<string, unknown>>(req, {});
  return await listCreditLines(ctx.admin, { pendingOnly: body.status === "pending" });
});
