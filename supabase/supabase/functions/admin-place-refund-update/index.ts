// Supabase Edge Function — admin-place-refund-update
//
// MESITA-7097: records a step of a closed place's refund ticket. The
// transfers are made by hand at the bank; no money moves here.
//
// Body:     { refund_id, action, guest_id?, text }
//   place_paid  the place's transfer reached Mesita; text is its reference
//   guest_paid  Mesita paid guest_id (the ticket's row); text is the
//               reference; the last guest completes the ticket
//   cancel      only before the place paid; text says why; the guests get
//               their credit back
// Response: { ok: true, refund_id, place_id, status }
// Errors:   bad_request, reference_required, note_required 400 · not_found
//           404 · not_open, not_funded, already_paid 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { updatePlaceRefund } from "../_shared/business/place-refund.ts";

serveJson("admin-place-refund-update", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await updatePlaceRefund(ctx.admin, ctx.user, bodyRes.body);
});
