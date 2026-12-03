// Supabase Edge Function — consumer-web-cancel-reservation (product caller)
//
// The guest cancels their OWN reservation from the app — the in-app half of
// the cancel paths (the other two are voice: agent-confirmer-reservation-cancel on
// the Confirmer call, agent-guest-reservation-cancel on the inbound line).
//
//   { reservation_id, reason? }
//
// Ownership is re-checked server-side (consumer_id === caller) — an id alone
// is never authority. Idempotent: cancelling a cancelled ticket is ok:true.
// A ticket whose slot already passed can't be cancelled (409) — there is
// nothing left to call off.
//
// The engine may still have a run in flight; it only ever writes to a ticket
// it already started, and the next state write loses to this one because the
// app reads `state` as the single visible verdict.
//
// Deploy: supabase functions deploy consumer-web-cancel-reservation

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readOwnedTicket } from "../_shared/reservations/reservation-owned.ts";
import {
  cancelOwnReservation,
  GUEST_CANCEL_COLUMNS,
  type GuestCancelRow,
} from "../_shared/reservations/reservation-guest-cancel.ts";

type Body = { reservation_id?: string; reason?: string };

serveJson("consumer-web-cancel-reservation", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const id = bodyRes.body.reservation_id;
  if (!id || typeof id !== "string") {
    return json({ ok: false, error: "reservation_id required" }, 400);
  }
  const reason = typeof bodyRes.body.reason === "string"
    ? bodyRes.body.reason.trim().slice(0, 300)
    : "";

  const { row, error: readErr } = await readOwnedTicket<GuestCancelRow>(admin, id, user.id, GUEST_CANCEL_COLUMNS);
  if (readErr) return json({ ok: false, error: readErr }, 500);
  // Same answer for "doesn't exist" and "not yours" — never leak existence.
  if (!row) {
    return json({ ok: false, error: "Reservation not found" }, 404);
  }

  return await cancelOwnReservation(ctx, id, reason, row);
});
