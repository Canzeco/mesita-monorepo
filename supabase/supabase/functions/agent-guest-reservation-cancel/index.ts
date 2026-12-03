// Supabase Edge Function — agent-guest-reservation-cancel (vendor caller)
//
// Caller = eleven-a3: the consumer INBOUND line. Cancels the caller's own
// ticket — ownership is re-verified server-side against the caller's phone
// number (never the LLM's word):
//
//   { caller_phone, reference_code, reason? }
//
// The ticket's consumer phone must be the same line as caller_phone, else 403.
// cancelled_by = consumer. Auth: anon bearer + x-agent-secret.
//
// Deploy: supabase functions deploy agent-guest-reservation-cancel

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import {
  cancelAsGuest,
  cleanNote,
  guestOwnsTicket,
  ticketByCode,
} from "../_shared/reservations/agent-tools.ts";

serveJson("agent-guest-reservation-cancel", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const body = await readJsonOr<{
    caller_phone?: unknown;
    reference_code?: unknown;
    reason?: unknown;
  }>(req, {});

  const ticket = await ticketByCode(admin, body.reference_code);
  if (!ticket) return json({ ok: false, error: "reservation not found for that reference_code" }, 404);
  if (!guestOwnsTicket(ticket, body.caller_phone)) {
    return json({
      ok: false,
      error: "caller number does not match this reservation's guest",
    }, 403);
  }
  if (ticket.state === "cancelled") {
    return json({ ok: true, already: true, reference_code: ticket.reference_code });
  }

  // Leg 5: a confirmed table means the place is holding it — it must hear.
  const res = await cancelAsGuest(
    admin,
    env,
    "agent-guest-reservation-cancel",
    ticket,
    cleanNote(body.reason),
  );
  if (!res.ok) return json({ ok: false, error: res.error }, 500);

  return json({
    ok: true,
    cancelled: true,
    reference_code: ticket.reference_code,
    place_notified: res.placeNotified,
  });
});
