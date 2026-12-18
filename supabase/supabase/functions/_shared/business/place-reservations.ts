// business-place-reservations-list's read (MESITA-7413): one place's tables
// booked through Mesita, newest ask first. Test-mode tickets are nobody's
// booking here, so they are left out of the rows and the count.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { zoneOr } from "../core/local-time.ts";
import { ticketSelect } from "../reservations/reservation-doc.ts";
import { withLegs } from "../reservations/reservation-legs-read.ts";
import { withTicketStatus } from "../reservations/reservation-list.ts";

const PAGE = 50;

/** No consumer_id: the place knows the name the table is under, never who the
 *  member is. reported_verdict and alternatives set an open counter-offer's
 *  deadline, as on the guest's own list. */
const COLUMNS =
  "id, reserved_at, party_size, state, reference_code, notes, guest_first_name, guest_last_name, attempts_state, reported_verdict, alternatives, created_at";

type TicketRow = {
  id: string;
  reserved_at: string;
  party_size: number;
  state: string;
  reference_code: string | null;
  notes: string | null;
  guest_first_name: string | null;
  guest_last_name: string | null;
  attempts_state: string | null;
  reported_verdict: string | null;
  alternatives: unknown;
  created_at: string;
};

export type PlaceReservationsInput = {
  placeId: string;
  timezone: string | null;
  since: Date | null;
  before: { created_at: string; id: string } | null;
};

export async function listPlaceReservations(admin: SupabaseClient, input: PlaceReservationsInput): Promise<Response> {
  const { placeId, timezone, since, before } = input;
  // The whole count rides on the first page only.
  let query = admin
    .from("reservations")
    .select(ticketSelect(COLUMNS), before ? undefined : { count: "exact" })
    .eq("place_id", placeId)
    .eq("is_test", false);
  if (since) query = query.gte("created_at", since.toISOString());
  if (before) {
    const at = `"${before.created_at}"`;
    query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.gt."${before.id}")`);
  }
  const { data, error, count } = await query.order("created_at", { ascending: false }).order("id").limit(PAGE + 1);
  if (error) {
    console.error("[business-place-reservations-list] tickets_read", error.message);
    return json({ ok: false, error: `tickets_read: ${error.message}` }, 500);
  }
  const all = (data ?? []) as unknown as TicketRow[];
  const rows = await withLegs<TicketRow>(admin, all.slice(0, PAGE), COLUMNS);
  const nowMs = Date.now();
  const last = rows[rows.length - 1];
  return json({
    ok: true,
    timezone: zoneOr(timezone),
    total: before ? null : count ?? null,
    next: all.length > PAGE && last ? { created_at: last.created_at, id: last.id } : null,
    rows: rows.map((r) => ({
      id: r.id,
      reserved_at: r.reserved_at,
      party_size: r.party_size,
      ticket_status: withTicketStatus({ ...r, place: { timezone } }, nowMs).ticket_status,
      name: [r.guest_first_name, r.guest_last_name].map((s) => (s ?? "").trim()).filter(Boolean).join(" ") || null,
      notes: r.notes?.trim() || null,
      reference_code: r.reference_code,
      created_at: r.created_at,
    })),
  });
}
