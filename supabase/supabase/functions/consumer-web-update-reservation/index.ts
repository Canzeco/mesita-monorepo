// Supabase Edge Function — consumer-web-update-reservation (product caller)
//
// The guest RESCHEDULES their own reservation from the app — new slot, party
// size, or note:
//
//   { reservation_id, reserved_at?: ISO, party_size?: number, notes?: string }
//
// New terms mean the place has to agree again, so this resets the ticket to
// the start of the lifecycle (back to `booking`) and re-fires the call engine:
// state → pending, the previous verdict/confirmation cleared, run state
// wiped, and negotiation_rounds back to 0 — an app reschedule is a deliberate
// human decision, so it earns a fresh pair of agent rounds rather than
// inheriting the cap burned by the last voice negotiation (decision, MESITA-775).
//
// Ownership is re-checked server-side. Cancelled or already-passed tickets
// can't be rescheduled — booking those again is a NEW reservation.
//
// A run mid-flight on the old terms writes nothing afterwards: run_id rotates
// here, every engine write is guarded by it, and a late call result finds no
// conversation id to land on (_shared/reservations/reservation-call-outcome.ts). The place
// leg starts fresh attempts (freshPlaceRound, MESITA-3630).
//
// Deploy: supabase functions deploy consumer-web-update-reservation

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { refuseOutsideTestPlace } from "../_shared/core/test-guest.ts";
import { readOwnedTicket } from "../_shared/reservations/reservation-owned.ts";
import {
  readRescheduleInput,
  RESCHEDULE_COLUMNS,
  type RescheduleBody,
  rescheduleReservation,
  type RescheduleRow,
} from "../_shared/reservations/reservation-reschedule.ts";

serveJson("consumer-web-update-reservation", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<RescheduleBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const input = readRescheduleInput(bodyRes.body);
  if (input instanceof Response) return input;

  const { row, error: readErr } = await readOwnedTicket<RescheduleRow>(admin, input.id, user.id, RESCHEDULE_COLUMNS);
  if (readErr) return json({ ok: false, error: readErr }, 500);
  if (!row) {
    return json({ ok: false, error: "Reservation not found" }, 404);
  }
  const testRefused = await refuseOutsideTestPlace(ctx, row.place_id);
  if (testRefused) return testRefused;

  return await rescheduleReservation(ctx, input, row);
});
