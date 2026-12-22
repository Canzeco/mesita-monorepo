// Supabase Edge Function — consumer-reservation-update (product caller)
//
// The guest RESCHEDULES their own reservation from the app — new slot, how
// flexible it is, party size, or note:
//
//   { reservation_id, reserved_at?: ISO, party_size?: number, notes?: string,
//     time_window_minutes?: 0|30|60 }
//
// New terms mean the place has to agree again, so this resets the ticket to
// the start of the lifecycle (back to `booking`) and re-fires the call engine:
// state → pending, the previous verdict/confirmation cleared and run state
// wiped.
//
// Each change counts as one of the guest's reservations of the month
// (MESITA-7258): past it, 409 { code: "reservation_limit_reached", limit }.
//
// Ownership is re-checked server-side. Cancelled or already-passed tickets
// can't be rescheduled — booking those again is a NEW reservation.
//
// A run mid-flight on the old terms writes nothing afterwards: run_id rotates
// here, every engine write is guarded by it, and a late call result finds no
// conversation id to land on (_shared/reservations/reservation-call-outcome.ts). The place
// leg starts fresh attempts (freshPlaceRound, MESITA-3630).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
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

serveJson("consumer-reservation-update", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "reservations");
  if (off) return off;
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
