// Supabase Edge Function — agent-reservation-get (vendor caller)
//
// Naming: caller-verb-words. Caller = eleven-agent — the ElevenLabs
// Reservationist calling home MID-CONVERSATION as a server tool (webhook on the
// agent), the same vendor-caller family as stripe-webhook-* / twilio-*. This is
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
// (a3_verify_caller); a place searches only its own (a4_find_reservation).
//
// Auth (two locks):
//   1. Gateway verify_jwt — the tool sends `Authorization: Bearer <anon key>`
//      (the anon key is a valid project JWT; it grants NOTHING here by itself).
//   2. `x-agent-secret` header must match the agents' tool secret (timing-safe).
//      It lives in Vault as agents_tool_secret, not in EF env, so it rotates
//      with SQL (MESITA-5623).
//
// Deploy: supabase functions deploy agent-reservation-get

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneDigits } from "../_shared/core/phone.ts";
import { codeLookupKey, guestOwnsTicket, placeNames, speakable, type SpeakableTicket } from "../_shared/reservations/agent-tools.ts";
import { placeZone } from "../_shared/core/local-time.ts";

type Body = {
  reference_code?: unknown;
  caller_phone?: unknown;
};

/** speakable's shape: place-local es-MX date + time the agent can speak back. */
type AgentTicket = ReturnType<typeof speakable>;

/** What a caller who is not the ticket's guest hears: the place, the date and
 *  the state, never the name, the notes, the party size or the time. */
type StrangerTicket = Pick<AgentTicket, "reference_code" | "place_name" | "date_es" | "state" | "is_test">;

async function searchReservations(admin: SupabaseClient, code: string, callerPhone: unknown): Promise<Array<{ ticket: AgentTicket; own: boolean }>> {
  type Row = SpeakableTicket & { place_id: string };
  const { data, error } = await admin
    .from("reservations")
    .select(
      "reference_code, reserved_at, party_size, state:status, notes, is_test, place_id, guest_first_name, guest_last_name, consumer:consumers(full_name, first_name, last_name, phone)",
    )
    .eq("reference_code", code)
    .limit(5);
  if (error) throw new Error(`reservations: ${error.message}`);
  // supabase-js types an embedded to-one relation as an ARRAY, so the direct
  // cast is "insufficiently overlapping" (TS2352); the runtime shape is one
  // object. Go through unknown rather than widen Row to a lie.
  const rows = (data ?? []) as unknown as Row[];
  if (rows.length === 0) return [];
  // reservations.place_id has no PostgREST FK hint to places — batch the
  // place names separately (same workaround as the engine).
  const placeName = await placeNames(admin, [...new Set(rows.map((r) => r.place_id))], "");
  return rows.map((r) => {
    const t = speakable(r, placeName.get(r.place_id)?.name ?? "", placeName.get(r.place_id)?.zone ?? placeZone(null));
    return { ticket: t, own: guestOwnsTicket(r as { consumer?: { phone?: string | null } | null }, callerPhone) };
  });
}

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

  let found: Array<{ ticket: AgentTicket; own: boolean }>;
  try {
    found = await searchReservations(admin, code, body.caller_phone);
  } catch (err) {
    console.error("[agent-reservation-get]", err instanceof Error ? err.message : String(err));
    return json({ ok: false, error: "Could not look the reservation up right now" }, 500);
  }
  const tickets: Array<AgentTicket | StrangerTicket> = found
    .sort((a, b) => (a.ticket.reserved_at < b.ticket.reserved_at ? 1 : -1))
    .slice(0, 5)
    .map(({ ticket, own }) => {
      if (own) return ticket;
      const { reference_code, place_name, date_es, state, is_test } = ticket;
      return { reference_code, place_name, date_es, state, is_test };
    });

  return json({ ok: true, found: tickets.length, tickets });
});
