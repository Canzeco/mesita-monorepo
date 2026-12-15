// Supabase Edge Function — admin-place-refund-open
//
// MESITA-7097: opens a closed place's refund ticket. Each guest's credit
// there is counted at face value, bonus included, and leaves the ledger; an
// unclaimed gift link goes back to its sender first. No money moves.
//
// Body:     { place_id, note? }
// Response: { ok: true, refund_id, owed_cents, currency, guests }
// Errors:   bad_request 400 · not_found 404 · place_open, already_open,
//           purchase_in_flight, bill_open, dispute_open, nothing_owed 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { openPlaceRefund } from "../_shared/business/place-refund.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("admin-place-refund-open", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await openPlaceRefund(ctx.admin, ctx.user, bodyRes.body, paymentsLivemode());
});
