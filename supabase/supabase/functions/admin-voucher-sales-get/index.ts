// Supabase Edge Function — admin-voucher-sales-get
//
// MESITA-5138: Admin › Offers' voucher sales, by week — the count and
// money of Welcome, Small, Medium and Big voucher sales, per place and in
// total — plus the dispute/chargeback alert: every voucher purchase a
// Stripe dispute has ever touched (Big first — MX$10,000 at +50% bonus),
// flagged on wallet_purchases by connect-events.ts's charge.dispute.created
// / charge.dispute.closed handler (MESITA-3460's door, MESITA-5138's write).
// Read-only; the rates it measures are cashback_defaults, Admin › Offers'
// own editable row.
// super_admins only.
//
// Body: none (POST {}).
// Response: { ok: true, window_weeks, weeks: VoucherSalesWeek[],
//   disputes: DisputedVoucher[] }
//   Each dispute carries ticket_status, the purchase's one status from the
//   ticket catalog (_shared/tickets/catalog.ts): processing |
//   paid_bonus_pending | completed | failed | disputed | refunded.
// Refusals: 401 · 403 (not a super_admin) · 500 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readVoucherSales } from "../_shared/admin/voucher-sales-read.ts";

serveJson("admin-voucher-sales-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  return readVoucherSales(admin);
});
