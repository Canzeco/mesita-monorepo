// Supabase Edge Function — agent-reservation-get (vendor caller)
//
// Naming: caller-verb-words. Caller = eleven-agent — the ElevenLabs
// Reservationist calling home MID-CONVERSATION as a server tool (webhook on the
// agent), the same vendor-caller family as the webhook-* doors. This is
// how "connect ElevenLabs to Supabase" works in Mesita: the agent never touches
// the DB — it calls an EF, like every other client.
//
// Looks up a reservation ticket in REAL TIME on the ONE reservations table
// (sandbox retired 2026-07-27; is_test rows are included on purpose — the
// agent must resolve operator test calls too). ONE lookup key:
//   { reference_code, caller_phone? } — the 8-digit code (exact). Only the
//   guest whose number matches the ticket hears the name, notes, party size
//   and time; anyone else hears the place, the date and the state.
// The name search is gone (MESITA-3973): this tool serves a3's unknown-number
// lane, and a name let any caller hear another guest's table ("la reservación
// a nombre de Juan Pérez"). A known caller hears only their own tickets
// (agent-caller-identify); a place searches only its own
// (agent-place-reservation-find).
//
// Answers { ok: true, found, tickets } · 400 no 8-digit code · 500 a failed read.
//
// Auth (two locks):
//   1. Gateway verify_jwt — the tool sends `Authorization: Bearer <anon key>`
//      (the anon key is a valid project JWT; it grants NOTHING here by itself).
//   2. `x-agent-secret` header must match the agents' tool secret (timing-safe).
//      It lives in Vault as agents_tool_secret, not in EF env, so it rotates
//      with SQL (MESITA-5623).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneDigits } from "../_shared/core/phone.ts";
import { codeLookupKey } from "../_shared/reservations/agent-tools.ts";
import { lookupTickets } from "../_shared/reservations/reservation-lookup.ts";

type Body = {
  reference_code?: unknown;
  caller_phone?: unknown;
};

serveJson("agent-reservation-get", async (req) => {
  // Lock 2 (lock 1 is the gateway's verify_jwt): the shared tool secret.
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const codeDigits = typeof body.reference_code === "string"
    ? phoneDigits(body.reference_code)
    : "";
  const code = codeLookupKey(codeDigits);
  if (!code) {
    return json({ ok: false, error: "Pass reference_code (8 digits); names are not searched" }, 400);
  }

  try {
    const tickets = await lookupTickets(admin, code, body.caller_phone);
    return json({ ok: true, found: tickets.length, tickets });
  } catch (err) {
    console.error("[agent-reservation-get]", err instanceof Error ? err.message : String(err));
    return json({ ok: false, error: "Could not look the reservation up right now" }, 500);
  }
});
