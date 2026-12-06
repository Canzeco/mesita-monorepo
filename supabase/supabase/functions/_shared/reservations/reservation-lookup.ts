// The agent's reservation lookup by 8-digit code: the guest whose number
// matches the ticket hears all of it, anyone else only the place, the date
// and the state.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { placeZone } from "../core/local-time.ts";
import { guestOwnsTicket, placeNames, speakable, type SpeakableTicket } from "./agent-tools.ts";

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

/** Up to five tickets for the code, newest first, each cut to what the caller may hear. */
export async function lookupTickets(admin: SupabaseClient, code: string, callerPhone: unknown): Promise<Array<AgentTicket | StrangerTicket>> {
  const found = await searchReservations(admin, code, callerPhone);
  return found
    .sort((x, y) => (x.ticket.reserved_at < y.ticket.reserved_at ? 1 : -1))
    .slice(0, 5)
    .map(({ ticket, own }) => {
      if (own) return ticket;
      const { reference_code, place_name, date_es, state, is_test } = ticket;
      return { reference_code, place_name, date_es, state, is_test };
    });
}
