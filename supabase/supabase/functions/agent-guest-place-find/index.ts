// Supabase Edge Function — agent-guest-place-find (vendor caller)
//
// Caller = Inbound from Any (fleet key a3), its guest lane (Mesita Line,
// MESITA-7188): a guest who called from their account's verified number
// names a place to eat. Finds it by Memo's own name search and, for the first
// match that takes tables, reads the day and hour they said there:
//
//   { caller_phone, place_name, date?, time?, party_size? }
//   → { found, places[≤3], best, slot? | slot_problem?, table_name }
//
// The guest is re-derived from the caller id (_shared/reservations/
// guest-line.ts); any other number answers 403 not_a_guest. Reads only.
// Auth: anon bearer + x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneTail } from "../_shared/reservations/agent-tools.ts";
import { findPlaceForGuest } from "../_shared/reservations/guest-line.ts";

serveJson("agent-guest-place-find", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ caller_phone?: unknown; place_name?: unknown; date?: unknown; time?: unknown; party_size?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : "");
  const party = Number(b.party_size);
  return await findPlaceForGuest(ctx.admin, phoneTail(b.caller_phone), {
    place_name: text(b.place_name),
    date: text(b.date),
    time: text(b.time),
    party_size: Number.isInteger(party) && party > 0 ? party : null,
  });
});
