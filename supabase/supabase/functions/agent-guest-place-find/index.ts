// Supabase Edge Function — agent-guest-place-find (vendor caller)
//
// Caller = Inbound from Any (fleet key a3), its guest lane (Mesita Line,
// MESITA-7188): whoever called to book (a guest, or since MESITA-7191 anyone
// Mesita can ring back) names a place to eat. Finds it by Memo's own name search and, for the first
// match that takes tables, reads the day and hour they said there:
//
//   { caller_phone, place_name, date?, time?, party_size? }
//   → { found, places[≤3], best, slot? | slot_problem?, table_name }
//
// The caller is re-derived from the caller id (_shared/reservations/
// guest-line.ts); a hidden number, or one Mesita does not ring, answers 403
// with its `say`. table_name is null for a caller with no account. Reads only.
// Auth: anon bearer + x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { findPlaceForGuest } from "../_shared/reservations/guest-line.ts";

serveJson("agent-guest-place-find", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ caller_phone?: unknown; place_name?: unknown; date?: unknown; time?: unknown; party_size?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : "");
  const party = Number(b.party_size);
  return await findPlaceForGuest(ctx.admin, b.caller_phone, {
    place_name: text(b.place_name),
    date: text(b.date),
    time: text(b.time),
    party_size: Number.isInteger(party) && party > 0 ? party : null,
  });
});
