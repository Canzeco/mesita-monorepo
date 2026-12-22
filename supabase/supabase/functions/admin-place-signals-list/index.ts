// Supabase Edge Function — admin-place-signals-list
//
// MESITA-7658: Admin › Approvals › Signals, in this server's Stripe mode. The
// places with a Commerce account that may have shut without telling Mesita,
// or that refuse their guests' credit. A signal changes nothing by itself:
// staff look, then pause sales (admin-place-offers-set) or dismiss the
// reports with a note (admin-closed-reports-dismiss).
//
// Body:     {}
// Response: { ok: true, threshold: { guests, days }, notice_on, places: [] }
//   (admin_place_signals). A place row: place_id, place_name, google,
//   place_status, closed_guests, closed_since, credit_guests, credit_since,
//   over, currency, owed_cents, guests_holding, commerce, commerce_number,
//   signed, vouchers_off, pay_off, notice.
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("admin-place-signals-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { data, error } = await ctx.admin.rpc("admin_place_signals", { p_livemode: paymentsLivemode() });
  if (error) return json({ ok: false, error: `admin_place_signals: ${error.message}` }, 500);
  return json({ ok: true, ...(data as Record<string, unknown>) });
});
