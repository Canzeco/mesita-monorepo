// Supabase Edge Function — admin-partners-list
//
// MESITA-5726 (Genesis I2, I5, point 20): Admin › Manage › Partners. Every
// partner (the guest's name, where their Stripe account stands), each code
// with its status (active, expired, deactivated) and expiry, and per code and
// per partner the number of purchases and the totals paid and earned per
// currency, in integer minor units with the currency code. Commissions are
// read in this server's Stripe mode. Each partner also carries its
// commissions, newest first, for the row that opens (MESITA-5755).
// super_admins only. The work is
// _shared/partners/admin.ts.
//
// Body: none
// Response: { ok: true, test_mode, partners: [{ id, consumer_id, name, stripe_status: "none" | "onboarding" | "ready",
//             deactivated_at, created_at, purchases, totals: [{ currency, purchases, paid_cents, commission_cents, transferred_cents }],
//             codes: [{ id, code, status, created_at, expires_at, deactivated_at, deactivated_by, purchases, totals }],
//             commissions: [{ id, created_at, code, purchase_kind: "place_create" | "premier", amount_paid_cents,
//                             commission_cents, currency, status, transferred_at }] }] }
//         | 401 signed out | 403 not a super-admin | 500 list_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { listPartnersForAdmin } from "../_shared/partners/admin.ts";

serveJson("admin-partners-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listPartnersForAdmin(ctx.admin, { livemode: paymentsLivemode() });
});
