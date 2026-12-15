// Supabase Edge Function — consumer-visits-list
//
// MESITA-3688: Activity › Visits. The signed-in guest's own PAID tabs (MESITA-5230:
// an unfinished ticket is never a visit) (Pay at the
// table), newest first, in the money mode the wallet uses, so Visits and
// Payments show the same world. Read-only. The work is _shared/bills/list-visits.ts.
//
// Body: { before?: ISO timestamp } (MESITA-4595: Load more asks for the
//   visits created before the oldest one it holds; absent, the newest)
// Response: { ok: true, visits: [{ tab_id, place: { id, name, slug,
//             photo_url }, ticket_status, cancel_reason, state, currency,
//             bill_cents, tip_cents, ticket,
//             cashback_cents,
//             created_at, paid_at, expires_at,
//             part_payment_ids }], truncated }
//   `ticket_status` (MESITA-5543): the visit's status in the ticket catalog,
//   always "completed" (a visit is a paid bill), with `cancel_reason` null.
//   `state` (MESITA-5810): the handshake's step, always "paid" here; a step,
//   not a status. No older tab word is sent.
//   `truncated`: more than 50 tabs exist (the app shows "50+").
//   `part_payment_ids`: every payment of that tab, any status; the app keeps
//   them out of Payments (one meal, one ticket).
//   401 sign_in · 400 `before` not a timestamp · 500 { ok: false, error:
//   "Couldn't load your visits",
//   request_id } (the log line carries the same request_id and the cause)
//
// Only paid bills are listed; this list never asks Stripe.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listVisits } from "../_shared/bills/list-visits.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("consumer-visits-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to see your visits" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  // An empty or unreadable body is the first page, as before MESITA-4595.
  const body = await readJsonOr<Record<string, unknown> | null>(req, {});
  const raw = body?.before;
  const before = typeof raw === "string" && raw !== "" ? raw : null;
  if (raw !== undefined && raw !== null && (before === null || !Number.isFinite(Date.parse(before)))) {
    return json({ ok: false, error: "before must be a timestamp" }, 400);
  }
  const res = await listVisits(admin, user.id, paymentsLivemode(), Date.now(), before && new Date(before).toISOString());
  if (!res.ok) return failWithRequestId("consumer-visits-list", "Couldn't load your visits", res.error);
  return json({ ok: true, visits: res.visits, truncated: res.truncated });
});
