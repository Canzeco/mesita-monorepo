// Supabase Edge Function — agent-confirmer-reservation-cancel (vendor caller)
//
// Caller = eleven-a2: the b2c OUTBOUND Confirmer. On the confirmation call the
// guest may simply cancel — this records it:
//
//   { reference_code, reason?, run_id? }   (run_id: an orphaned run writes nothing)
//
// state → cancelled, cancelled_by = consumer (it is the guest's decision,
// captured by the agent). Answers { ok, cancelled, reference_code,
// place_notified } · 404 unknown code · a refusal from cancelRefusalReply.
// Auth: anon bearer + x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import {
  cancelAsGuest,
  cancelRefusalReply,
  cleanNote,
  staleRunReply,
  ticketByCode,
} from "../_shared/reservations/agent-tools.ts";
import { guestCancelUntilOf } from "../_shared/reservations/reservation-guest-cancel.ts";

serveJson("agent-confirmer-reservation-cancel", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const bodyRes = await readJson<{
    reference_code?: unknown;
    reason?: unknown;
    run_id?: unknown;
  }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const ticket = await ticketByCode(admin, body.reference_code);
  if (!ticket) {
    return json({
      ok: false,
      error: "reservation not found for that reference_code",
    }, 404);
  }
  // Stale-run guard: a call from an orphaned run writes nothing.
  const stale = staleRunReply(body, ticket);
  if (stale) return stale;

  // A CONFIRMED table is being walked away from — the place is holding it and
  // must hear (docs/reservations/paths-end-to-end.md), as does an open counter-offer
  // (MESITA-3630). Other pending tickets owe nothing.
  const res = await cancelAsGuest(
    admin,
    env,
    "agent-confirmer-reservation-cancel",
    // An open counter-offer keeps the door open until its deadline, as in
    // the app (MESITA-5917).
    {
      ...ticket,
      cancel_until: await guestCancelUntilOf(admin, {
        ...ticket,
        attempts_state: ticket.attempts_state ?? null,
      }),
    },
    cleanNote(body.reason),
  );
  if (res.kind !== "cancelled") {
    return cancelRefusalReply(res, { reference_code: ticket.reference_code })!;
  }

  return json({
    ok: true,
    cancelled: true,
    reference_code: ticket.reference_code,
    place_notified: res.noticeArmed,
  });
});
