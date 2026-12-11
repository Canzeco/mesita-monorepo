// Supabase Edge Function — agent-place-reservation-cancel (vendor caller)
//
// Caller = eleven-a4: the business INBOUND line. A verified place cancels a
// booking at ITS OWN place ("we're closed that night") — scope re-verified
// server-side against the caller's phone number:
//
//   { caller_phone, reference_code, reason? }
//
// The ticket's place must own the calling line (places.phone or the
// reservation_target endpoint), else 403. cancelled_by = business — and
// the guest is then CALLED: cancelTicket owes notice_kind='guest_cancel' and
// the engine (intent cancel_notice) puts a2 on the line with call_context
// "cancelled_by_venue" (docs/reservations/paths-end-to-end.md). The guest's
// Me › Notifications row is written here too (outcome place_cancelled).
// Auth: anon bearer + x-agent-secret.
//
// Deploy: supabase functions deploy agent-place-reservation-cancel

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { type CancelBody, cancelForPlaceLine } from "../_shared/reservations/place-lane.ts";

serveJson("agent-place-reservation-cancel", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const bodyRes = await readJson<CancelBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  return await cancelForPlaceLine({ env, admin }, body);
});
