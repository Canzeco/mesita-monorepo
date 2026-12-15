// Supabase Edge Function — agent-place-reservation-find (vendor caller)
//
// Caller = eleven-a3's place lane (a4 merged into a3, MESITA-3974). Finds a
// reservation at the CALLER'S OWN place by whatever the place says: the name
// it is under (misheard names welcome), the day, the hour, the party size
// (MESITA-3956, a forgiving search — _shared/reservations/reservation-search.ts). Returns
// the closest matches, best first; the agent reads the best one back to
// confirm. A dictated 8-digit code is looked up exactly, and only within the
// caller's place (MESITA-3622: another place's code reads as not found):
//
//   { caller_phone, guest_name?, date?, time?, party_size?, reference_code? }
//
// Scope is re-verified server-side: the calling line must belong to the place
// (places.phone or the reservation_target endpoint), and only that place's
// book is searched. No usable caller number (under 10 digits): 200
// { verified: false }; no clue and no code: 400. Auth: anon bearer +
// x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneTail } from "../_shared/reservations/agent-tools.ts";
import { findForPlaceLine } from "../_shared/reservations/place-lane.ts";
import type { SearchClues } from "../_shared/reservations/reservation-search.ts";

serveJson("agent-place-reservation-find", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<{
    caller_phone?: unknown;
    guest_name?: unknown;
    date?: unknown;
    time?: unknown;
    party_size?: unknown;
    reference_code?: unknown;
  }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const tail = phoneTail(body.caller_phone);
  if (tail.length < 10) {
    return json({ ok: true, verified: false, reason: "caller number unavailable" });
  }
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const party = Number(body.party_size);
  const clues: SearchClues = {
    name: text(body.guest_name) || undefined,
    date: text(body.date) || undefined,
    time: text(body.time) || undefined,
    party_size: Number.isInteger(party) && party > 0 ? party : undefined,
  };
  const code = text(body.reference_code);
  if (!code && !clues.name && !clues.date && !clues.time && !clues.party_size) {
    return json({ ok: false, error: "a name, day, hour, party size or reference_code is required" }, 400);
  }

  return await findForPlaceLine(admin, tail, code, clues);
});
