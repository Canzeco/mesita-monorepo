// Supabase Edge Function — admin-stripe-entries-list
//
// MESITA-7452: Admin › Sales. Stripe's balance entries, newest first, 50 a
// page: Mesita's own account and every account a place has or had, read live.
//
// Body: { before?: the `next` of the page before }
// Response: { ok: true, rows: [{ id, at, type, description, account,
//   amount_cents, fee_cents, net_cents, currency, status, test, url }],
//   next, incomplete: [names], unavailable: [names], connect_url }
//   `incomplete`: Stripe did not answer for these accounts; `next` asks again.
//   `unavailable`: Stripe does not let Mesita read these accounts.
// Refusals: 401 · 403 (not a super_admin) · 400 (before) · 500 · 502 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isEntryCursor, listStripeEntries } from "../_shared/admin/stripe-entries.ts";

serveJson("admin-stripe-entries-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { before } = await readJsonOr<{ before?: unknown }>(req, {});
  if (before != null && !isEntryCursor(before)) return json({ ok: false, error: "before must be the next of the page before" }, 400);
  return listStripeEntries(ctx.admin, before ?? null);
});
