// Supabase Edge Function — admin-tickets-list
//
// MESITA-7412: Admin › Tickets. One page of one list across every place,
// newest first: views, likes, visits, vouchers, gifts (100 a page) or payouts
// (10 a page, read live from Stripe). Payments follow PAYMENTS_STRIPE_MODE.
//
// Body: { list: views|likes|visits|vouchers|gifts|payouts,
//         before?: the `next` of the page before }
// Response: { ok: true, list, rows: [{ id, at, place: { id, name } | null,
//   guest?, other?, status?, amount_cents?, tip_cents?, bonus_cents?,
//   currency?, voucher?, bank?, arrives? }], next, incomplete? }
//   `status` is a ticket catalog key; a payout's is Stripe's own word.
//   `incomplete`: Stripe did not answer for one of the accounts.
// Refusals: 401 · 403 (not a super_admin) · 400 (list or before) · 500 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listTickets, readTicketsRequest } from "../_shared/admin/tickets-list.ts";

serveJson("admin-tickets-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const request = readTicketsRequest(await readJsonOr<unknown>(req, {}));
  if ("error" in request) return json({ ok: false, error: request.error }, 400);
  return listTickets(ctx.admin, request);
});
