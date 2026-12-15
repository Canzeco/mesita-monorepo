// Supabase Edge Function — admin-closures-list
//
// MESITA-7097: Admin › Credit Lines › Closures, in this server's Stripe mode.
//
// Body:     {}
// Response: { ok: true, check: [], closed: [], refunds: [] } (admin_closures):
//   check    open places guests reported closed, or Google calls closed;
//   closed   places Mesita closed, what they owe, whether a ticket is live;
//   refunds  the refund tickets with each guest's part, live ones first.
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("admin-closures-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { data, error } = await ctx.admin.rpc("admin_closures", { p_livemode: paymentsLivemode() });
  if (error) return json({ ok: false, error: `admin_closures: ${error.message}` }, 500);
  return json({ ok: true, ...(data as Record<string, unknown>) });
});
