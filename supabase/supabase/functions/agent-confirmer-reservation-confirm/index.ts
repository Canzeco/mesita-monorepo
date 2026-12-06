// Supabase Edge Function — agent-confirmer-reservation-confirm (vendor caller)
//
// Caller = eleven-a2: the b2c OUTBOUND Confirmer — the agent leg that calls
// the human guest. Records the guest's answer and DRIVES THE NEGOTIATION LOOP:
//
//   { reference_code, new_date?: "YYYY-MM-DD", new_time?: "HH:mm", note? }
//
// Plain acceptance → consumer_confirmed_at stamps (both-sides-confirmed when the
// place already said yes). A datetime — the guest picking one of the place's
// alternatives OR proposing something entirely new ("mejor mañana a las 9") —
// moves reserved_at, returns the ticket to pending and RE-FIRES the Booker
// (internal-reservation-call-place) so the place gets the follow-up call:
// consumer ⇒ agent ⇒ business, double calls until both sides match. Partial
// input is fine — a missing date or time defaults from the current reservation.
// Capped at 2 negotiation rounds; past the cap the ticket parks in-app
// (parked: true) instead of dialing again. Each round starts fresh place
// call attempts (MESITA-3630, _shared/reservations/reservation-negotiation.ts).
// Auth: anon bearer + x-agent-secret (see _shared/reservations/agent-tools.ts).
//
// Deploy: supabase functions deploy agent-confirmer-reservation-confirm

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { type GuestAnswerBody, recordGuestAnswer } from "../_shared/reservations/guest-answer.ts";

serveJson("agent-confirmer-reservation-confirm", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const bodyRes = await readJson<GuestAnswerBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  return await recordGuestAnswer({ env, admin }, body);
});
