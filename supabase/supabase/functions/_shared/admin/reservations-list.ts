// admin-reservations-list · Manage › Reservations' read (MESITA-5448):
// every ticket, newest first, with its guest and place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readKeyset } from "./read-capped.ts";
import { attachPlaces } from "../reservations/reservation-places.ts";
import { ticketSelect } from "../reservations/reservation-doc.ts";
import { withTicketStatus } from "../reservations/reservation-list.ts";
import {
  CALL_COLUMNS,
  type CallRow,
  flattenLegs,
} from "../reservations/reservation-split.ts";
import { callLegViews } from "../reservations/call-log.ts";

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
  /** With alternatives: an open counter-offer reads Pending until its
   *  deadline, as on the guest's list (MESITA-5917). */
  reported_verdict: string | null;
  alternatives: unknown;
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
  "id, reserved_at, party_size, state, reference_code, notes, guest_first_name, guest_last_name, is_test, attempts_state, reported_verdict, alternatives, created_at, confirmed_at, cancelled_at, consumer_id, place_id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What narrows the admin list (MESITA-7325): one guest's tickets, and the
 *  last row of the page before, to read the next ROW_CAP older ones. */
export type ReservationListFilter = { consumerId: string | null; before: { created_at: string; id: string } | null };

/** The request body as a filter, or the reason it is refused. */
export function readReservationListFilter(body: unknown): ReservationListFilter | { error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  let consumerId: string | null = null;
  if (b.consumer_id !== undefined && b.consumer_id !== null) {
    if (typeof b.consumer_id !== "string" || !UUID.test(b.consumer_id)) return { error: "consumer_id must be a uuid" };
    consumerId = b.consumer_id;
  }
  let before: ReservationListFilter["before"] = null;
  if (b.before !== undefined && b.before !== null) {
    const c = b.before as Record<string, unknown>;
    if (
      typeof c !== "object" || typeof c.created_at !== "string" || Number.isNaN(Date.parse(c.created_at)) ||
      !/^[0-9T:.+\-Z ]+$/.test(c.created_at) || typeof c.id !== "string" || !UUID.test(c.id)
    ) return { error: "before must be { created_at, id }" };
    before = { created_at: c.created_at, id: c.id };
  }
  return { consumerId, before };
}

/** Reservation tickets for the admin list, newest first, ROW_CAP a page. */
export async function listAllReservations(
  admin: SupabaseClient,
  filter: ReservationListFilter = { consumerId: null, before: null },
): Promise<Response> {
  let query = admin.from("reservations").select(ticketSelect(ADMIN_COLUMNS));
  if (filter.consumerId) query = query.eq("consumer_id", filter.consumerId);
  // The order is (created_at desc, id asc): a key, so a ticket made while
  // the operator reads is never skipped or shown twice.
  if (filter.before) {
    const at = `"${filter.before.created_at}"`;
    query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.gt."${filter.before.id}")`);
  }
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .limit(ROW_CAP + 1);
  if (error) {
    console.error("[admin-reservations-list] tickets_read", error.message);
    return json({ ok: false, error: `tickets_read: ${error.message}` }, 500);
  }
  const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const capped = page.length > ROW_CAP;
  // Each ticket's four calls, read once: attempts_state for the row, and
  // every leg's own note and log rows for its call history (MESITA-5562).
  const calls: CallRow[] = [];
  const ticketIds = page.slice(0, ROW_CAP).map((r) => String(r.id));
  for (let i = 0; i < ticketIds.length; i += LOOKUP_CHUNK) {
    const c = await admin
      .from("reservation_calls")
      .select(CALL_COLUMNS)
      .in("reservation_id", ticketIds.slice(i, i + LOOKUP_CHUNK));
    if (c.error) {
      console.error("[admin-reservations-list] calls_read", c.error.message);
      return json(
        { ok: false, error: `tickets_read: ${c.error.message}` },
        500,
      );
    }
    calls.push(...((c.data ?? []) as unknown as CallRow[]));
  }
  const callsOf = new Map<string, CallRow[]>();
  for (const c of calls) {
    const list = callsOf.get(c.reservation_id);
    if (list) list.push(c);
    else callsOf.set(c.reservation_id, [c]);
  }
  const rows = flattenLegs(
    page.slice(0, ROW_CAP),
    ADMIN_COLUMNS,
    calls,
    [],
  ) as unknown as TicketRow[];

  const guests = new Map<string, GuestRow>();
  const consumerIds = [
    ...new Set(rows.map((r) => r.consumer_id).filter((v): v is string => !!v)),
  ];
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
    withPlaces.push(
      ...(await attachPlaces(admin, rows.slice(i, i + LOOKUP_CHUNK))),
    );
  }

  const nowMs = Date.now();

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
        // older `state` and `attempts_state`.
        ticket_status: withTicketStatus(r, nowMs).ticket_status,
        reference_code: r.reference_code,
        notes: r.notes,
        guest_first_name: r.guest_first_name,
        guest_last_name: r.guest_last_name,
        is_test: r.is_test === true,
        attempts_state: r.attempts_state,
        calls: callLegViews(callsOf.get(r.id) ?? []),
        created_at: r.created_at,
        confirmed_at: r.confirmed_at,
        cancelled_at: r.cancelled_at,
        consumer_id: r.consumer_id,
        consumer_first_name: guest?.first_name?.trim() || null,
        member_number: guest?.code ?? null,
        place: r.place
          ? {
            id: r.place.id,
            slug: r.place.slug,
            name: r.place.name,
            timezone: r.place.timezone,
          }
          : null,
      };
    }),
  });
}

/** How many of this month's reservations each guest has used, for Admin ›
 *  Consumers (MESITA-7323): reservation_month_used for every guest at once.
 *  The same two counts as that database function (every non-test ticket made
 *  since `monthStart`, plus every change taken under `limitKey`), read whole
 *  and added per guest. Change the function and this together. Throws on a
 *  failed page: a part is never shown as the whole. */
export async function monthReservationsUsed(admin: SupabaseClient, monthStart: string, limitKey: string): Promise<Map<string, number>> {
  type Ticket = { id: string; consumer_id: string | null };
  type Take = { id: number; subject: string };
  const [tickets, takes] = await Promise.all([
    readKeyset<Ticket>((after, limit) => {
      let q = admin.from("reservations").select("id, consumer_id").eq("is_test", false).gte("created_at", monthStart);
      if (after) q = q.gt("id", after.id);
      return q.order("id", { ascending: true }).limit(limit) as unknown as PromiseLike<{ data: Ticket[] | null; error: { message: string } | null }>;
    }),
    readKeyset<Take>((after, limit) => {
      let q = admin.from("app_limit_takes").select("id, subject").eq("key", limitKey).gte("at", monthStart);
      if (after) q = q.gt("id", after.id);
      return q.order("id", { ascending: true }).limit(limit) as unknown as PromiseLike<{ data: Take[] | null; error: { message: string } | null }>;
    }),
  ]);
  const used = new Map<string, number>();
  for (const t of tickets) if (t.consumer_id) used.set(t.consumer_id, (used.get(t.consumer_id) ?? 0) + 1);
  for (const t of takes) used.set(t.subject, (used.get(t.subject) ?? 0) + 1);
  return used;
}
