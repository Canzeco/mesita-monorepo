// Supabase Edge Function — consumer-web-confirm-reservation (product caller)
//
// Authenticated guest accepts the place's confirmation, or picks one of the
// place's structured alternatives, without an a2 phone call (MESITA-787
// app-only notify). Mirrors the accept / on-the-spot paths of
// agent-confirmer-reservation-confirm under consumer ownership.
//
// Body:
//   { reservation_id: uuid }
//   { reservation_id: uuid, new_date?: "YYYY-MM-DD", new_time?: "HH:mm" }
//     — when date/time provided, must match a place alternative (matchesOffer)
//   { reservation_id: uuid, change: "accept" | "decline" }
//     — the guest's answer to a change the place asked for on a3's line
//       (MESITA-4073, _shared/reservations/reservation-change.ts): accept moves the table
//       on the spot; decline keeps the original and a1 tells the place.
//
// Deploy: supabase functions deploy consumer-web-confirm-reservation

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { refuseOutsideTestPlace } from "../_shared/core/test-guest.ts";
import { readOwnedTicket } from "../_shared/reservations/reservation-owned.ts";
import {
  ANSWER_COLUMNS,
  type AnswerBody,
  answerReservation,
  type AnswerTicket,
} from "../_shared/reservations/reservation-answer.ts";

serveJson("consumer-web-confirm-reservation", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const consumerId = user.id;

  const bodyRes = await readJson<AnswerBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  if (!body.reservation_id || typeof body.reservation_id !== "string") {
    return json({ ok: false, error: "reservation_id required" }, 400);
  }

  const { row: ticket, error: loadErr } = await readOwnedTicket<AnswerTicket>(
    admin,
    body.reservation_id,
    consumerId,
    ANSWER_COLUMNS,
    { excludeTest: true },
  );
  if (loadErr) return json({ ok: false, error: loadErr }, 500);
  if (!ticket) {
    return json({ ok: false, error: "reservation not found" }, 404);
  }
  const testRefused = await refuseOutsideTestPlace(ctx, ticket.place_id);
  if (testRefused) return testRefused;

  return await answerReservation(ctx, consumerId, body, ticket);
});
