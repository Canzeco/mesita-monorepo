// Supabase Edge Function — admin-bill-offer-stats-get
//
// MESITA-5145: Admin › Offers' Pay Bill offer numbers, the last 30 days.
//   - shown: distinct bill_id of pay_bill_offer_shown events (sent once per
//     bill id); not_now: distinct bill_id of pay_bill_offer_dismissed;
//   - bought: paid wallet_purchases with origin = 'pay_bill' (counted on
//     the server; there is no client "bought" event);
//   - net cost per bill-offer purchase: its bonus at menu price over the bill
//     it paid (the guest's first paid tab at that place after it, with
//     credit applied);
//   - leftover follow-through: each bill-offer guest's place balance right
//     after the bill against what they spend at that place in the next 30
//     days (credit at a place is one shared pot). Under half: Pato reviews
//     the box and the tiers (`review`).
// super_admins only. Read-only.
//
// Body: none (POST {}).
// Response: { ok: true, stats: { window_days, shown, not_now, bought,
//   net_cost_bps, net_cost_n, follow_through_bps, follow_through_n, review,
//   oldest_purchase_at } } (see _shared/admin/bill-offer-stats.ts)
// Refusals: 401 · 403 (not a super_admin) · 500 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readBillOfferStats } from "../_shared/admin/bill-offer-stats-read.ts";

serveJson("admin-bill-offer-stats-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return readBillOfferStats(ctx.admin);
});
