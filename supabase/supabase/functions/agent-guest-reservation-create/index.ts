// Supabase Edge Function — agent-guest-reservation-create (vendor caller)
//
// Caller = Inbound from Any (fleet key a3), its guest lane (Mesita Line,
// MESITA-7188): the guest said yes to the read-back, so Mesita asks the place
// for the table. Through the app's own booking door (createReservation:
// caps, hours, one live table per place, the test guest's limit), with the
// answer asked for by phone: Outbound to Place (a1) rings the place now and
// Outbound to Guest (a2) rings the guest back, from the same number.
//
//   { caller_phone, conversation_id, place_id, date, time, party_size,
//     first_name?, last_name?, notes?, seating? }
//   → { booked, reference_code, place_name, date_es, time_es, … }
//   refusals answer { ok: false, code, say } — the line the agent says
//
// The caller is re-derived from the caller id: a guest books on their own
// account, anyone else (MESITA-7191) on one the line makes for the number,
// with first_name and last_name required; a retried tool call replays the
// ticket it made (request_id from the conversation). Auth: anon bearer +
// x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { bookForGuest } from "../_shared/reservations/guest-line.ts";
import { SEATING_VALUES } from "../_shared/reservations/reservation-shape.ts";

serveJson("agent-guest-reservation-create", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  const text = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const placeId = text(b.place_id, 40);
  if (!placeId) return json({ ok: false, error: "place_id required" }, 400);
  const seating = text(b.seating);
  return await bookForGuest(ctx.env, ctx.admin, b.caller_phone, {
    place_id: placeId,
    date: text(b.date),
    time: text(b.time),
    party_size: Math.trunc(Number(b.party_size)),
    first_name: text(b.first_name),
    last_name: text(b.last_name),
    notes: text(b.notes, 300),
    seating: (SEATING_VALUES as readonly string[]).includes(seating) ? seating : "any",
    conversation_id: text(b.conversation_id, 120),
  });
});
