// The guest's own reservations, upcoming or past, with the place summary:
// consumer-reservations-list' read (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { ticketSelect } from "./reservation-doc.ts";
import { PASSED_GRACE_MS } from "./reservation-shape.ts";
import { withLegs } from "./reservation-legs-read.ts";
import { attachPlaces } from "./reservation-places.ts";
import { reservationTicketStatus, type TicketStatusKey } from "../tickets/catalog.ts";
import { placeZone } from "../core/local-time.ts";
import { pendingUntil } from "./reservation-negotiation.ts";

// Everything that ended without a live booking. `passed` is NOT here: it's
// derived (confirmed + slot behind us), never stored — no cron to keep honest.
/** The flat columns the guest's list reads (call and change fields come from
 *  reservation_calls / reservation_changes, MESITA-5451). */
const LIST_COLUMNS =
  "id, reserved_at, party_size, time_window_minutes, state, reference_code, notes, confirmed_at, cancelled_at, created_at, place_id, attempts_state, next_attempt_at, call_attempts, consumer_confirmed_at, alternatives, reported_verdict, guest_first_name, guest_last_name, confirmed_terms, change_state, change_reserved_at, change_party_size, change_note, change_expires_at, cancelled_by, modification_of, end_reason";

const TERMINAL_STATES = [
  "declined",
  "cancelled",
  "unreachable",
  "unresolved",
] as const;

/** What a list row's one status reads: the ticket's stored state (the wire
 *  name of reservations.status), its booking call's state and its time. A
 *  row that also carries its verdict, offers and place reads an open
 *  counter-offer's deadline too (MESITA-5917). */
type TicketStatusFacts = {
  state: string;
  attempts_state?: string | null;
  reserved_at: string;
  reported_verdict?: string | null;
  alternatives?: unknown;
  place?: { timezone?: unknown; lng?: unknown } | null;
};

/** A list row with `ticket_status`, its one status from the ticket catalog
 *  (MESITA-5546): pending, calling, confirmed, declined, cancelled, expired or
 *  completed, and `pending_until`, the instant a pending ticket stops waiting
 *  (null on any other state): its time, or an open counter-offer's deadline
 *  when that is later (MESITA-5917). The apps hand `pending_until` back to the
 *  catalog's mapper, so a list left open reads Expired at the same instant.
 *  Derived on every read and never stored: Calling is a pending ticket whose
 *  booking call is on the line now, and it reads Pending again the moment
 *  that call ends. `state` and `attempts_state` ride on unchanged. Null only
 *  for a stored state the catalog does not hold. */
export function withTicketStatus<T extends TicketStatusFacts>(
  row: T,
  nowMs: number,
): T & { ticket_status: TicketStatusKey<"reservation"> | null; pending_until: string | null } {
  const until = row.state === "pending"
    ? pendingUntil(
      {
        state: row.state,
        attempts_state: row.attempts_state ?? null,
        reported_verdict: row.reported_verdict ?? null,
        reserved_at: row.reserved_at,
        alternatives: row.alternatives ?? null,
      },
      placeZone(row.place),
    )
    : null;
  const pending_until = until && Number.isFinite(until.getTime()) ? until.toISOString() : null;
  return {
    ...row,
    ticket_status: reservationTicketStatus(
      { status: row.state, attempts_state: row.attempts_state, reserved_at: row.reserved_at, pending_until },
      nowMs,
    ),
    pending_until,
  };
}

export type ReservationListScope ="upcoming" | "past" | "all";

type NamedRow = { guest_first_name: string | null; guest_last_name: string | null };

/** The name each table is under (MESITA-3609): what the guest typed on the
 *  Reserve form (MESITA-3607), else, on older tickets, the caller's profile
 *  name. One profile read, and only when some row needs it. A failed read
 *  leaves the nulls: a name is never worth failing the list. */
async function withGuestNames<T extends NamedRow>(
  admin: SupabaseClient,
  consumerId: string,
  rows: T[],
): Promise<T[]> {
  const blank = (s: string | null) => !(s ?? "").trim();
  if (!rows.some((r) => blank(r.guest_first_name) && blank(r.guest_last_name))) return rows;
  const { data, error } = await admin
    .from("consumers")
    .select("first_name, last_name")
    .eq("id", consumerId)
    .maybeSingle();
  if (error) {
    console.error("[consumer-reservations-list] consumer name:", error.message);
    return rows;
  }
  if (!data) return rows;
  return rows.map((r) =>
    blank(r.guest_first_name) && blank(r.guest_last_name)
      ? { ...r, guest_first_name: data.first_name ?? null, guest_last_name: data.last_name ?? null }
      : r
  );
}

/** The caller's tickets in `scope`, at most `limit`, test-mode tickets (is_test)
 *  included: a ticket the guest booked in test mode is theirs and listed. */
export async function listGuestReservations(
  admin: SupabaseClient,
  consumerId: string,
  scope: ReservationListScope,
  limit: number,
  /** One ticket by id (the reservation page): the caller's own row wherever it
   *  sits in their history, never cut off by `limit`. */
  id?: string,
): Promise<Response> {
  // No place embed: attachPlaces reads the places (reservation-places.ts).
  let q = admin
    .from("reservations")
    .select(
      // attempts_state / call_attempts let the app separate `created` (no dial
      // yet) from `booking` (agent working it) — see the lifecycle in the
      // consumer adapter. confirmed_terms (MESITA-4076): a table time limit or
      // tolerance a1 accepted for the guest, shown on a confirmed table.
      // reserved_at is the booked time: a confirmed outcome moves it to the
      // time a1 took inside the guest's window (MESITA-3957).
      // change_* is a change the place asked for, which
      // the guest accepts or declines on the reservation page (MESITA-4073).
      // cancelled_by and modification_of (MESITA-5282): "Place cancelled"
      // and "Moving" in the guest's one status. end_reason (MESITA-7176): why
      // a ticket ended with no table.
      ticketSelect(LIST_COLUMNS),
    )
    // A ticket booked in test mode (is_test, MESITA-5921) is the guest's own
    // and is listed like any other.
    .eq("consumer_id", consumerId)
    // "upcoming" reads soonest first; "past" and "all" read newest first, so
    // the limit cuts the oldest tickets and never the guest's newest bookings.
    .order("reserved_at", { ascending: scope === "upcoming" })
    .limit(limit);
  if (id) q = q.eq("id", id);

  // Scope is DATE-AWARE, not state-only: a confirmed table whose slot came
  // and went is "passed" and belongs in History, never in Upcoming forever.
  // The grace keeps tonight's booking in Upcoming while you're at it.
  const passedCutoff = new Date(Date.now() - PASSED_GRACE_MS).toISOString();
  if (scope === "upcoming") {
    q = q.in("status", ["pending", "confirmed"]).gte("reserved_at", passedCutoff);
  } else if (scope === "past") {
    // Terminal outcomes at any date, OR a live ticket whose slot has passed.
    q = q.or(
      `status.in.(${TERMINAL_STATES.join(",")}),` +
        `and(status.in.(pending,confirmed),reserved_at.lt.${passedCutoff})`,
    );
  }

  const { data, error } = await q;
  if (error) return json({ ok: false, error: error.message }, 500);
  // deno-lint-ignore no-explicit-any
  const legs = await withLegs<any>(admin, data as unknown as Record<string, unknown>[], LIST_COLUMNS);
  const rows = await withGuestNames(admin, consumerId, legs);
  const withPlaces = await attachPlaces(admin, rows);
  // One clock for the whole answer.
  const nowMs = Date.now();
  // consumer_notify rides on for shipped app builds, which still read it
  // (MESITA-7295): every guest hears in the app. The column is gone (MESITA-7296).
  const reservations = withPlaces.map((r) => ({ ...withTicketStatus(r, nowMs), consumer_notify: "app" }));
  return json({ ok: true, reservations });
}
