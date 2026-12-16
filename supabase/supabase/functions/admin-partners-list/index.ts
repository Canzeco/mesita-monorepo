// Supabase Edge Function — admin-partners-list
//
// MESITA-5726, MESITA-7132: Admin › People › Referrals. Every partner (the
// guest's name, whether Stripe can pay their bank account, their money by
// state), each code with its status (active, expired, deactivated) and
// expiry, per code and per partner the number of purchases and the totals
// paid and earned per currency, and each partner's commissions, newest first,
// for the row that opens (MESITA-5755). Amounts are integer minor units with
// the currency code, in the Stripe mode the buyers pay in. super_admins only.
// The work is _shared/partners/admin.ts.
//
// Body: none
// Response: { ok: true, test_mode, partners: [{ id, consumer_id, name, bank_ready: boolean,
//             deactivated_at, created_at, purchases, totals: [{ currency, purchases, paid_cents, commission_cents }],
//             money: CommissionTotals[] (_shared/partners/commission-ledger.ts),
//             codes: [{ id, code, status, created_at, expires_at, deactivated_at, deactivated_by, purchases, totals }],
//             commissions: [{ id, created_at, code, purchase_kind: "place_create" | "premier", amount_paid_cents,
//                             commission_cents, currency, state: CommissionState, paid_at }] }] }
//         | 401 signed out | 403 not a super-admin | 500 list_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { boostLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { listPartnersForAdmin } from "../_shared/partners/admin.ts";

serveJson("admin-partners-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listPartnersForAdmin(ctx.admin, { livemode: boostLivemode() });
});
