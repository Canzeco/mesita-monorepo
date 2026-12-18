"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { ticketStatus } from "@mesita/place-profile/lib/ticket-catalog";

/** One call of one leg (MESITA-5562). A call logged before that issue carries
 *  only the first four fields. */
export type AdminReservationCallEntry = {
  n: number;
  started_at: string;
  conversation_id: string | null;
  result: string;
  ended_at?: string | null;
  duration_secs?: number | null;
  /** What the call earned, in one line. */
  outcome?: string | null;
  /** The agent's summary of the conversation. */
  summary?: string | null;
};

/** One of a reservation's two legs: its own last line and a row per call. */
export type AdminReservationCallLeg = {
  leg: "booking" | "notice";
  subkind: string | null;
  status: string;
  note: string | null;
  entries: AdminReservationCallEntry[];
};

/** One reservation ticket as admin-reservations-list returns it. */
export type AdminReservation = {
  id: string;
  reserved_at: string;
  party_size: number;
  state: string;
  /** The ticket's one status, a reservation key of the ticket status catalog
   *  (MESITA-5546): pending, calling, confirmed, declined, cancelled, expired
   *  or completed. Null only for a stored state the catalog does not know. */
  ticket_status: string | null;
  reference_code: string | null;
  notes: string | null;
  guest_first_name: string | null;
  guest_last_name: string | null;
  is_test: boolean;
  attempts_state: string | null;
  /** Absent only while the function's older build is still live. */
  calls?: AdminReservationCallLeg[];
  created_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
  consumer_id: string | null;
  consumer_first_name: string | null;
  member_number: string | null;
  place: { id: string; slug: string | null; name: string | null; timezone: string } | null;
};

type ListReservationsResult = ActionResult<{
  reservations: AdminReservation[];
  capped: boolean;
}>;

type ServerReservation = Omit<AdminReservation, "ticket_status"> & { ticket_status?: unknown };

/** The row's catalog status: the server's `ticket_status` (MESITA-5546) when
 *  it is a reservation key of the catalog, else none. Nothing is mapped here. */
function catalogStatus(r: ServerReservation): string | null {
  return typeof r.ticket_status === "string" && ticketStatus("reservation", r.ticket_status) ? r.ticket_status : null;
}

/** Reservation tickets, newest first, 500 a page (admin-reservations-list,
 *  MESITA-3960). `guest` keeps one guest's tickets; `before` is the last row
 *  already shown, to read the next older page (MESITA-7325). Read-only. */
export async function listReservations(
  guest: string | null = null,
  before: { created_at: string; id: string } | null = null,
): Promise<ListReservationsResult> {
  const r = await efInvoke<{ reservations?: ServerReservation[]; capped?: boolean }>(
    "admin-reservations-list",
    { ...(guest ? { consumer_id: guest } : {}), ...(before ? { before } : {}) },
  );
  if (!r.ok) return { ok: false, error: r.error };
  const reservations = (r.data.reservations ?? []).map((row) => ({ ...row, ticket_status: catalogStatus(row) }));
  return { ok: true, reservations, capped: r.data.capped === true };
}
