// Supabase Edge Function — agent-place-reservation-change (vendor caller)
//
// Caller = eleven-a3's place lane (a4 merged into a3, MESITA-3974). A place
// that calls Mesita's line about one of its CONFIRMED tables asks to move it
// to another time and/or another party size (MESITA-4073, Pato: a4 "can
// change the time or party size, not only cancel. The guest is told in the
// app and accepts the change."):
//
//   { caller_phone, reference_code, new_date?, new_time?, new_party_size?, reason? }
//
// new_date is YYYY-MM-DD and new_time HH:mm (24 h), both on the place's own
// clock; a missing one keeps the table's. Nothing moves yet: the ticket
// carries the proposal (change_*), the guest gets a Me › Notifications row
// and answers in the app (consumer-reservation-confirm). A decline or no
// answer keeps the original table and a1 tells the place
// (_shared/reservations/reservation-change.ts).
//
// Scope is re-verified server-side: the calling line must belong to the
// place, and another place's code reads as not found. Auth: anon bearer +
// x-agent-secret.
//
// Deploy: supabase functions deploy agent-place-reservation-change

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { type ChangeBody, proposeChangeForPlaceLine } from "../_shared/reservations/place-lane.ts";

serveJson("agent-place-reservation-change", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<ChangeBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  return await proposeChangeForPlaceLine(admin, body);
});
