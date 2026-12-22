// Supabase Edge Function — consumer-reservation-create (product caller)
//
// Authenticated. Creates a reservation row for the caller and hands it to
// the Reservationist, capped per guest per month (_shared/reservations/reservation-cap.ts).
// Cancelled tickets count, and so does every change (MESITA-7158, MESITA-7258).
//
// Body:
//   { project_id: uuid, reserved_at: iso8601 (future), party_size: 1..10, notes?: string,
//     first_name?, last_name?: string,  // the name the table is under (MESITA-3607)
//     consumer_phone?: string | null,   // older builds only (MESITA-5295): a callback number;
//                                       // absent = the account's, "" or null = none
//     consumer_notify?: "app" | "call",  // older builds only: ignored (MESITA-7295)
//     request_id?: uuid,                  // one per Reserve request (MESITA-3619)
//     time_window_minutes?: 0|30|60,      // default 30 (MESITA-3957)
//     seating?: "any"|"inside"|"outside"|"bar",  // default any
//     confirm_notify?: "app"|"call" }  // older builds only: ignored
//
// Response:
//   { ok: true, reservation: {…}, call_triggered, replayed? }
//   409 { code: "already_reserved", reservation_id } — a live ticket at this
//       place, at any time (one per place per guest, MESITA-3640)
//   409 { code: "reservation_limit_reached", limit } — the monthly cap
//
// A RESERVATION ALWAYS MOVES (MESITA-3619, _shared/reservations/reservation-create.ts):
// the same request_id returns the ticket it already made; a second live
// live ticket at the same place is refused (MESITA-3640); and the ticket is born
// scheduled and due now, so the minute cron moves it if the immediate push
// below is lost. The engine decides WHEN the first call rings (MESITA-3626):
// now when the place is open, else at its opening time.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { refuseOutsideTestPlace } from "../_shared/core/test-guest.ts";
import { createReservation } from "../_shared/reservations/reservation-book.ts";
import { type CreateBody, readCreateInput } from "../_shared/reservations/reservation-book-input.ts";

serveJson("consumer-reservation-create", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "reservations");
  if (off) return off;

  const bodyRes = await readJson<CreateBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  if (!body.project_id || typeof body.project_id !== "string") {
    return json({ ok: false, error: "project_id required" }, 400);
  }
  if (!body.reserved_at || typeof body.reserved_at !== "string") {
    return json({ ok: false, error: "reserved_at (ISO 8601) required" }, 400);
  }
  const testRefused = await refuseOutsideTestPlace(ctx, body.project_id);
  if (testRefused) return testRefused;
  const input = readCreateInput(body);
  if (input instanceof Response) return input;

  return await createReservation(ctx, input);
});
