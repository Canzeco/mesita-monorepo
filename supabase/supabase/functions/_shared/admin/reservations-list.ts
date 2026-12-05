// admin-reservations-list · Manage › Reservations' read (MESITA-5448):
// every ticket, newest first, with its guest and place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { attachPlaces } from "../reservations/reservation-places.ts";
import { PASSED_GRACE_MS, ticketSelect, withLegs } from "../reservations/reservation-doc.ts";
import { withTicketStatus } from "../reservations/reservation-list.ts";

const ROW_CAP = 500;
// `.in()` travels in the GET query string; look ids up in slices.
const LOOKUP_CHUNK = 100;

type TicketRow = {
  id: string;
  reserved_at: string;
  party_size: number;
  state: string;
  reference_code: string | null;
  notes: string | null;
  guest_first_name: string | null;
  guest_last_name: string | null;
  is_test: boolean | null;
  attempts_state: string | null;
  created_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
  consumer_id: string | null;
  place_id: string | null;
};
type GuestRow = { id: string; first_name: string | null; code: string | null };

/** The flat columns the admin list reads (attempts_state comes from
 *  reservation_calls, MESITA-5451). */
const ADMIN_COLUMNS =
  "id, reserved_at, party_size, state, reference_code, notes, guest_first_name, guest_last_name, is_test, attempts_state, created_at, confirmed_at, cancelled_at, consumer_id, place_id";

/** Every reservation ticket for the admin list, capped at ROW_CAP. */
export async function listAllReservations(admin: SupabaseClient): Promise<Response> {
  const { data, error } = await admin
    .from("reservations")
    .select(ticketSelect(ADMIN_COLUMNS))
    .order("created_at", { ascending: false })
    .order("id")
    .limit(ROW_CAP + 1);
  if (error) {
    console.error("[admin-reservations-list] tickets_read", error.message);
    return json({ ok: false, error: `tickets_read: ${error.message}` }, 500);
  }
  let all: TicketRow[];
  try {
    all = await withLegs<TicketRow>(admin, data as unknown as TicketRow[], ADMIN_COLUMNS);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[admin-reservations-list] calls_read", msg);
    return json({ ok: false, error: `tickets_read: ${msg}` }, 500);
  }
  const capped = all.length > ROW_CAP;
  const rows = all.slice(0, ROW_CAP);

  const guests = new Map<string, GuestRow>();
  const consumerIds = [...new Set(rows.map((r) => r.consumer_id).filter((v): v is string => !!v))];
  for (let i = 0; i < consumerIds.length; i += LOOKUP_CHUNK) {
    const g = await admin
      .from("consumers")
      .select("id, first_name, code")
      .in("id", consumerIds.slice(i, i + LOOKUP_CHUNK));
    if (g.error) {
      console.error("[admin-reservations-list] guests_read", g.error.message);
      return json({ ok: false, error: `guests_read: ${g.error.message}` }, 500);
    }
    for (const row of (g.data ?? []) as GuestRow[]) guests.set(row.id, row);
  }

  // attachPlaces does one `.in()` per call; keep each under the URL limit.
  const withPlaces: Awaited<ReturnType<typeof attachPlaces<TicketRow>>> = [];
  for (let i = 0; i < rows.length; i += LOOKUP_CHUNK) {
    withPlaces.push(...(await attachPlaces(admin, rows.slice(i, i + LOOKUP_CHUNK))));
  }

  // "Passed" is derived, never stored (same rule as the guest's list): a
  // confirmed table whose time is more than PASSED_GRACE_MS behind us.
  const nowMs = Date.now();
  const passedCutoff = nowMs - PASSED_GRACE_MS;

  return json({
    ok: true,
    capped,
    reservations: withPlaces.map((r) => {
      const guest = r.consumer_id ? guests.get(r.consumer_id) : undefined;
      return {
        id: r.id,
        reserved_at: r.reserved_at,
        party_size: r.party_size,
        state: r.state,
        // The one status from the ticket catalog (MESITA-5546), beside the
        // older `state`, `passed` and `attempts_state`.
        ticket_status: withTicketStatus(r, nowMs).ticket_status,
        passed: r.state === "confirmed" && Date.parse(r.reserved_at) < passedCutoff,
        reference_code: r.reference_code,
        notes: r.notes,
        guest_first_name: r.guest_first_name,
        guest_last_name: r.guest_last_name,
        is_test: r.is_test === true,
        attempts_state: r.attempts_state,
        created_at: r.created_at,
        confirmed_at: r.confirmed_at,
        cancelled_at: r.cancelled_at,
        consumer_id: r.consumer_id,
        consumer_first_name: guest?.first_name?.trim() || null,
        member_number: guest?.code ?? null,
        place: r.place
          ? { id: r.place.id, slug: r.place.slug, name: r.place.name, timezone: r.place.timezone }
          : null,
      };
    }),
  });
}
