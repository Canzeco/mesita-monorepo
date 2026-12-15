// Shared implementation for the eleven-a1..a3 caller families — the THREE
// Reservationist agents' mid-call server tools (plain webhook tools on the
// ElevenLabs agents; MCP deliberately unused). One agent = one caller prefix:
//
//   eleven-a1-*  c2b outbound — the Booker calls the place for the guest
//   eleven-a2-*  b2c outbound — the Confirmer calls the human guest
//   eleven-a3-*  inbound     — anyone calls Mesita's one number; the caller
//                id picks the lane (place, guest or unknown). The a4_* tool
//                names are the place lane's tools, kept as they are.
//
// Endpoints stay THIN — one capability per EF, auth + data shaping here.
// Auth (two locks, same as agent-reservation-get): gateway verify_jwt
// via the anon-key bearer, then `x-agent-secret` matched timing-safe against
// the agents' tool secret in Vault (agents_tool_secret, MESITA-5623).
//
// Inbound scope rule: a3/a4 tools NEVER trust the LLM's claims — identity is
// re-derived server-side from the caller's phone number (the agent passes
// {{system__caller_id}}), and every mutation re-checks that the ticket
// belongs to that verified caller.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { phoneDigits } from "../core/phone.ts";
import { esDate, esTime } from "./es-speak.ts";
import { PLACE_ZONE_COLUMNS, placeZone, zoneDay, zonedInstant, zoneTime } from "../core/local-time.ts";
import { readTicket, ticketSelect, writeReservation } from "./reservation-doc.ts";
import { owedNotice, type ReservationPatch } from "./reservation-shape.ts";
import { withLegs } from "./reservation-legs-read.ts";
import { slotHasPassed } from "./reservation-bounds.ts";
import { fromPlaceIdRow } from "../places/place-id.ts";
import { REMINDER_CLEAR } from "./reservation-reminder.ts";
import { guestName, ticketGuestName } from "./reservation-guest-name.ts";
import { readPlaces } from "../places/place-read.ts";

// The guest display name lives in a leaf (the engine needs it without this
// module); re-exported for the a1..a4 tools.
export { guestName };

/**
 * Stale-run guard (eng-review 2026-08-04): run_id rides every outbound call
 * as a bound dynamic variable. A mismatch means this CALL belongs to an
 * orphaned run (the guest rescheduled/cancelled mid-call) — ignore the
 * write, tell the agent to wrap up gracefully. Returns the reply to send, or
 * null when the call is current.
 */
export function staleRunReply(
  body: { run_id?: unknown },
  ticket: { run_id: string | null },
): Response | null {
  const callRunId = typeof body.run_id === "string" ? body.run_id.trim() : "";
  if (callRunId && ticket.run_id && callRunId !== ticket.run_id) {
    return json({
      ok: true,
      stale_run: true,
      ignored: true,
      say: "Esa reservación acaba de cambiar desde la app; Mesita le confirma los nuevos datos por ahí.",
    });
  }
  return null;
}

// ── Phone matching (inbound identity) ────────────────────────────────────────

/** Last 10 digits — MX numbers compare equal across +52 / +521 / bare forms. */
export function phoneTail(v: unknown): string {
  const digits = typeof v === "string" ? phoneDigits(v) : "";
  return digits.slice(-10);
}

export function sameLine(a: unknown, b: unknown): boolean {
  const ta = phoneTail(a);
  const tb = phoneTail(b);
  return ta.length === 10 && ta === tb;
}

// ── Who may touch a ticket (MESITA-3973) ─────────────────────────────────────
// The caller is the platform's caller id (system__caller_id), never what they
// say. Pato, 2026-11-14: "someone calling x guest number wanting to edit y
// geust number ticket. that should not be allowed. same for x place number".

/** The only key get_reservation looks a reservation up by: its 8-digit code.
 *  A name is never a key: it let any caller hear another guest's table. */
export function codeLookupKey(digits: string): string | null {
  return /^\d{8}$/.test(digits) ? digits : null;
}

/** A guest calling may touch only a ticket booked from their own number. */
export function guestOwnsTicket(
  ticket: { consumer?: { phone?: string | null } | null } | null,
  callerPhone: unknown,
): boolean {
  return !!ticket && sameLine(ticket.consumer?.phone, callerPhone);
}

/** A place calling may touch only its own tickets: the caller is one of its lines. */
export function placeOwnsTicket(
  place: { phone?: string | null; reservation_target?: string | null } | null,
  callerPhone: unknown,
): boolean {
  return !!place && (sameLine(place.phone, callerPhone) || sameLine(place.reservation_target, callerPhone));
}

type CallerPlace = {
  id: string;
  name: string | null;
  phone: string | null;
  reservation_target: string | null;
  timezone?: string | null;
  lng?: number | null;
  /** The thumbnail of a Me › Notifications row a place's call writes (MESITA-4073). */
  photos?: unknown;
};

/**
 * A PostgREST `match` (POSIX regex) for a number that ends in these 10 digits
 * with anything but digits between them. Google stores a place's phone with
 * spaces ("+52 81 8335 6200"), so the digits never sit side by side and a
 * plain `ilike %8183356200%` matched none of the 247 live places
 * (MESITA-4143). Digits only: nothing in it is special to PostgREST's `or`.
 */
export function lineEndingPattern(tail: string): string {
  return tail.split("").join("[^0-9]*") + "[^0-9]*$";
}

/**
 * Every place whose line is calling (places.phone or the reservation_target
 * endpoint), matched on the last 10 digits, by name. `tail` is the caller's
 * phoneTail. More than one when a restaurant group answers several places'
 * reservations on one desk (live 2026-11-16: 3 lines, 6 places): that line
 * speaks for all of them, the same rule placeOwnsTicket already applies.
 */
export async function placesByCallerLine(
  admin: SupabaseClient,
  tail: string,
): Promise<CallerPlace[]> {
  if (!/^\d{10}$/.test(tail)) return [];
  const p = lineEndingPattern(tail);
  // The phone is on places, the endpoint on place_settings (MESITA-5494): one
  // query per column, merged by id, first 20 by name.
  const columns = `id, name, phone, reservation_target, photos, ${PLACE_ZONE_COLUMNS}`;
  const [byPhone, byTarget] = await Promise.all([
    readPlaces(admin, columns, { raw: true }).filter("phone", "match", p).order("name", { ascending: true }).limit(20),
    readPlaces(admin, columns, { raw: true }).filter("reservation_target", "match", p).order("name", { ascending: true }).limit(20),
  ]);
  const error = byPhone.error ?? byTarget.error;
  if (error) throw new Error(`place line lookup failed: ${error.message}`);
  const merged = new Map<string, CallerPlace>();
  for (const row of [...(byPhone.data ?? []), ...(byTarget.data ?? [])] as CallerPlace[]) merged.set(row.id, row);
  return [...merged.values()]
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
    .slice(0, 20)
    .filter((pl) => sameLine(pl.phone, tail) || sameLine(pl.reservation_target, tail));
}

/** How a3 names the caller's place(s): "Ijen y Kaum Bali". */
export function lineName(places: Array<{ name?: string | null }>): string {
  const names = places.map((p) => (p.name ?? "").trim()).filter(Boolean);
  if (names.length <= 1) return names[0] ?? "(sin nombre)";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

// ── Speakable formatting ─────────────────────────────────────────────────────

// Spoken es-MX formatting moved to ./es-speak.ts (a leaf — two EFs needed the
// wording without this module's Supabase client and ticket shapes). Still
// exported here: `speakable` below is built from them, and the a1..a4 tools
// import them from the module they already use.
export { esDate, esTime };

/** Place-local "YYYY-MM-DD" + "HH:mm" → Date, in the place's zone (MESITA-3626). */
export function parsePlaceLocal(date: unknown, time: unknown, zone: string): Date | null {
  if (typeof date !== "string" || typeof time !== "string") return null;
  return zonedInstant(date.trim(), time.trim(), zone);
}

/** ISO instant → place-local "YYYY-MM-DD" — defaulting for partial changes. */
export function placeLocalDate(iso: string, zone: string): string {
  return zoneDay(new Date(iso), zone);
}

/** ISO instant → place-local "HH:mm" (24h). */
export function placeLocalTime(iso: string, zone: string): string {
  return zoneTime(new Date(iso), zone);
}

// ── Guest-name matching (the PRIMARY lookup key — the code is secondary) ─────

/** Lowercase + accent-strip so "López" matches "lopez". */
function nameKey(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * An ilike pattern that ignores accents (MESITA-3622): every vowel and n
 * becomes the one-character wildcard `_`, so "Lopez" finds "López" and
 * "Nunez" finds "Núñez" in the database. Wider than the truth on purpose;
 * a caller must narrow the rows in code. No Edge Function calls it today,
 * only its test. PostgREST's .or() syntax characters and wildcards are
 * stripped first.
 */
export function accentTolerantPattern(term: string): string {
  const key = nameKey(term.replace(/[,()%*_\\]/g, ""));
  return key ? `%${key.replace(/[aeioun]/g, "_")}%` : "";
}

// ── Ticket reads ─────────────────────────────────────────────────────────────

const TICKET_SELECT =
  "id, run_id, reference_code, reserved_at, party_size, state, notes, is_test, place_id, consumer_id, reported_verdict, reported_time, alternatives, consumer_confirmed_at, negotiation_rounds, guest_first_name, guest_last_name, time_window_minutes, modification_of, notice_state, attempts_state, consumer:consumers(full_name, first_name, last_name, phone)";

export type TicketRow = {
  run_id: string | null;
  id: string;
  reference_code: string | null;
  reserved_at: string;
  party_size: number;
  state: string;
  notes: string | null;
  is_test: boolean;
  place_id: string;
  project_id: string;
  consumer_id: string;
  reported_verdict: string | null;
  reported_time?: string | null;
  modification_of?: string | null;
  notice_state?: string | null;
  attempts_state?: string | null;
  alternatives: unknown;
  consumer_confirmed_at: string | null;
  negotiation_rounds: number;
  guest_first_name?: string | null;
  guest_last_name?: string | null;
  /** MESITA-3957: minutes either side a1 may take alone. */
  time_window_minutes?: number | null;
  consumer: {
    full_name: string | null;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
  } | null;
};

function asTicket(row: Record<string, unknown> | null): TicketRow | null {
  return (fromPlaceIdRow(row) as TicketRow | null) ?? null;
}

function asTickets(rows: unknown): TicketRow[] {
  return ((rows ?? []) as unknown[]).map((row) =>
    fromPlaceIdRow(row as Record<string, unknown>) as TicketRow
  );
}

/**
 * Place id → name and zone (the zone the agents speak its times in,
 * MESITA-3626). `fallback` stands in for a place with no name: the a3 tools
 * say "(sin nombre)", agent-reservation-get sends "".
 */
export async function placeNames(
  admin: SupabaseClient,
  ids: string[],
  fallback = "(sin nombre)",
): Promise<Map<string, { name: string; zone: string }>> {
  if (ids.length === 0) return new Map();
  const { data } = await readPlaces(admin, `id, name, ${PLACE_ZONE_COLUMNS}`, { raw: true })
    .in("id", ids);
  return new Map(
    ((data ?? []) as { id: string; name: string | null; timezone?: unknown; lng?: unknown }[]).map(
      (p) => [p.id, { name: p.name ?? fallback, zone: placeZone(p) }],
    ),
  );
}

/** The ticket fields `speakable` reads — a TicketRow, or a narrower row. */
export type SpeakableTicket =
  & Pick<TicketRow, "reference_code" | "reserved_at" | "party_size" | "state" | "notes" | "is_test">
  & {
    guest_first_name?: string | null;
    guest_last_name?: string | null;
    consumer: {
      full_name: string | null;
      first_name: string | null;
      last_name: string | null;
    } | null;
  };

/** The shape every agent tool speaks — es-MX ready, in the place's zone. */
export function speakable(r: SpeakableTicket, placeName: string, zone: string) {
  return {
    reference_code: r.reference_code ?? null,
    guest_name: ticketGuestName(r, "(sin nombre)"),
    place_name: placeName,
    date_es: esDate(r.reserved_at, zone),
    time_es: esTime(r.reserved_at, zone),
    reserved_at: r.reserved_at,
    party_size: r.party_size,
    state: r.state,
    notes: r.notes ?? null,
    is_test: !!r.is_test,
  };
}

/** Exact lookup by the 8-digit reference code (digits extracted from input). */
export async function ticketByCode(
  admin: SupabaseClient,
  codeRaw: unknown,
): Promise<TicketRow | null> {
  const digits = typeof codeRaw === "string" ? phoneDigits(codeRaw) : "";
  if (!/^\d{8}$/.test(digits)) return null;
  const { data } = await admin
    .from("reservations")
    .select(ticketSelect(TICKET_SELECT))
    .eq("reference_code", digits)
    .maybeSingle();
  const [row] = await withLegs(admin, data ? [data as unknown as Record<string, unknown>] : [], TICKET_SELECT);
  return asTicket(row ?? null);
}

/**
 * A place's own ticket, or null (MESITA-3622): a4 looks a dictated code up
 * only within the verified caller's place, so another place's code reads as
 * not found.
 */
export function ownTicket<T extends { place_id: string }>(ticket: T | null, placeId: string): T | null {
  return ticket && ticket.place_id === placeId ? ticket : null;
}

/** A verified consumer's newest tickets (is_test included — agent surface). */
export async function ticketsOfConsumers(
  admin: SupabaseClient,
  consumerIds: string[],
  limit = 5,
): Promise<TicketRow[]> {
  if (consumerIds.length === 0) return [];
  const { data } = await admin
    .from("reservations")
    .select(ticketSelect(TICKET_SELECT))
    .in("consumer_id", consumerIds)
    .order("created_at", { ascending: false })
    .limit(limit);
  // supabase-js types an embedded to-one relation as an ARRAY, so the direct
  // cast is "insufficiently overlapping" (TS2352). The runtime shape is a
  // single object; go through unknown rather than widen TicketRow to a lie.
  return asTickets(await withLegs(admin, data as unknown as Record<string, unknown>[], TICKET_SELECT));
}

/** A verified place's book, soonest first from six hours ago. */
export async function ticketsOfPlace(
  admin: SupabaseClient,
  projectId: string,
  limit = 8,
): Promise<TicketRow[]> {
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const { data } = await admin
    .from("reservations")
    .select(ticketSelect(TICKET_SELECT))
    .eq("place_id", projectId)
    .gte("reserved_at", since)
    .order("reserved_at", { ascending: true })
    .limit(limit);
  // supabase-js types an embedded to-one relation as an ARRAY, so the direct
  // cast is "insufficiently overlapping" (TS2352). The runtime shape is a
  // single object; go through unknown rather than widen TicketRow to a lie.
  return asTickets(await withLegs(admin, data as unknown as Record<string, unknown>[], TICKET_SELECT));
}

// ── Mutations ────────────────────────────────────────────────────────────────

/** The states a cancel can end: a table still being booked or held. */
const LIVE_STATES = ["pending", "confirmed"] as const;

/** What a cancel door answers, before or after its write (MESITA-5919). */
type CancelOutcome =
  | { kind: "cancelled"; noticeArmed: boolean }
  | { kind: "already" }
  | { kind: "refused"; code: "final" | "passed"; error: string }
  | { kind: "error"; error: string };

const REFUSED_FINAL = {
  kind: "refused",
  code: "final",
  error: "This reservation has already ended; there is nothing to cancel.",
} as const;
const REFUSED_PASSED = {
  kind: "refused",
  code: "passed",
  error: "This reservation already happened.",
} as const;

/**
 * The read-side gate every cancel door shares: a cancelled ticket answers
 * `already`, a final one (declined, unreachable, unresolved) and one
 * whose time has passed are refused. null = live, go on to the write, which
 * judges the state again under the row lock.
 */
export function cancelGate(state: string, reservedAt: string, nowMs: number): CancelOutcome | null {
  if (state === "cancelled") return { kind: "already" };
  if (!(LIVE_STATES as readonly string[]).includes(state)) return REFUSED_FINAL;
  // Once the slot's time has passed the call was spent (MESITA-4139); a
  // place's "cancel" of a past table is a no-show, not a cancel.
  if (slotHasPassed(reservedAt, nowMs)) return REFUSED_PASSED;
  return null;
}

/** The line an agent says on a refused cancel (MESITA-5945), never the raw
 *  error: a2, a3 and the place lane read it from the 409's `say`. */
export const REFUSED_SAY: Record<"final" | "passed", string> = {
  final: "Esa reservación ya terminó, así que no hay nada que cancelar.",
  passed: "La hora de esa reservación ya pasó, así que ya no se puede cancelar.",
};

/** A door's reply for every outcome but `cancelled`, which each door shapes. */
export function cancelRefusalReply(res: CancelOutcome, alreadyFields: Record<string, unknown>): Response | null {
  switch (res.kind) {
    case "cancelled":
      return null;
    case "already":
      return json({ ok: true, already: true, ...alreadyFields });
    case "refused":
      return json({ ok: false, code: res.code, error: res.error, say: REFUSED_SAY[res.code] }, 409);
    case "error":
      return json({ ok: false, error: res.error }, 500);
  }
}

/** A notice that is dialing now: re-arming it would ring a second call and
 *  break the running call's outcome guard. A parked one (`scheduled`) or one
 *  not yet claimed (`pending`) is replaced: on a live ticket that can only
 *  be the kept-table notice (change_declined). A dialing one owes the cancel
 *  from its outcome (MESITA-5925), or, put back unplaced by the reaper, from
 *  the engine, which turns it into the cancel notice (MESITA-5927). */
const NOTICE_DIALING = ["running"];

/**
 * Cancel + owe the notice, as a compare-and-swap (MESITA-5919): the write
 * lands only while the ticket is live (pending or confirmed), under
 * reservation_write's row lock, so of two cancels at once exactly one lands.
 * `notice` names the side that must HEAR about it (docs/reservations/
 * paths-end-to-end.md): 'place_cancel' when the guest walks away from a table the place
 * is holding, 'guest_cancel' when the place calls it off. null = nobody to
 * tell (the ticket never got confirmed). The notice is armed only when no
 * notice is dialing; the cancel itself lands either way. When `noticeArmed`,
 * the caller fires the engine with intent 'cancel_notice'; the retry cron is
 * the safety net for a notice left 'pending'. A write that lost answers
 * `already` (another cancel won) or `refused` (the ticket ended otherwise).
 */
export async function cancelTicket(
  admin: SupabaseClient,
  id: string,
  by: "consumer" | "business" | "agent",
  reason: string,
  notice: "place_cancel" | "guest_cancel" | null = null,
): Promise<CancelOutcome> {
  const live = { field: "state", op: "in" as const, v: [...LIVE_STATES] };
  const cancel = {
    state: "cancelled",
    cancelled_at: new Date().toISOString(),
    cancelled_by: by,
    outcome_note: reason ? reason.slice(0, 300) : null,
    // A cancelled ticket must never wake again as a booking or a callback —
    // and rotating run_id ORPHANS any runner mid-flight: its guarded writes
    // die on the spot instead of racing this cancel (eng-review 2026-08-04).
    attempts_state: "cancelled",
    next_attempt_at: null,
    callback_state: "skipped",
    callback_next_attempt_at: null,
    ...REMINDER_CLEAR,
    run_id: crypto.randomUUID(),
    claimed_at: null,
  } satisfies ReservationPatch;

  if (notice) {
    const armed = await writeReservation(admin, {
      mode: "update",
      id,
      patch: { ...cancel, ...owedNotice(notice) },
      guards: [live, { field: "notice_state", op: "not_in", v: NOTICE_DIALING }],
      select: "id",
    });
    if (armed.ok) return { kind: "cancelled", noticeArmed: true };
    if (armed.code !== "PGRST116") return { kind: "error", error: armed.error };
  }
  const plain = await writeReservation(admin, { mode: "update", id, patch: cancel, guards: [live], select: "id" });
  if (plain.ok) return { kind: "cancelled", noticeArmed: false };
  if (plain.code !== "PGRST116") return { kind: "error", error: plain.error };

  // Lost: the ticket stopped being live between the door's read and this
  // write. Answer by what it is now.
  const now = await readTicket<{ state: string }>(admin, id, "state");
  if (now.error) return { kind: "error", error: now.error };
  if (!now.row) return { kind: "error", error: "reservation not found" };
  return now.row.state === "cancelled" ? { kind: "already" } : REFUSED_FINAL;
}

/**
 * The guest walks away from their own ticket — the tail the three guest-side
 * cancel doors share (app, a2 Confirmer, a3 inbound). A CONFIRMED table means
 * the place is holding it and must hear (docs/reservations/paths-end-to-end.md); so
 * does an open counter-offer — a1 asked the place to hold its options
 * (MESITA-3630; the engine speaks it as an "offer_release"). Other pending
 * tickets owe nothing. A cancelled ticket answers `already`; a final one or
 * one whose time has passed is refused, before and under the write
 * (MESITA-5919). Fires the notice hop only when this cancel armed one. Each
 * caller shapes its own response from the result (cancelRefusalReply).
 */
export async function cancelAsGuest(
  admin: SupabaseClient,
  env: EFEnv,
  callerName: string,
  ticket: {
    id: string;
    state: string;
    reserved_at: string;
    /** When the door closes if not at reserved_at: the app door's open
     *  counter-offer deadline (MESITA-5917, guestCancelUntil). */
    cancel_until?: string | null;
    reported_verdict?: string | null;
    modification_of?: string | null;
  },
  reason: string,
): Promise<CancelOutcome> {
  const gate = cancelGate(ticket.state, ticket.cancel_until ?? ticket.reserved_at, Date.now());
  if (gate) return gate;
  // The place is holding a table when the ticket is confirmed, when a1 already
  // reported a yes or a counter-offer (the post-call flip to confirmed can
  // still be in flight), or when a pending move still remembers the old slot
  // (MESITA-4146).
  const placeHolds = ticket.state === "confirmed" ||
    (ticket.state === "pending" &&
      (ticket.reported_verdict === "counter_offer" ||
        ticket.reported_verdict === "confirmed" ||
        !!ticket.modification_of));
  const notice = placeHolds ? "place_cancel" as const : null;
  const res = await cancelTicket(admin, ticket.id, "consumer", reason, notice);

  // Fire-and-forget: the engine acks early; a lost invoke is caught by the
  // retry cron, which sweeps notice_state='pending'.
  if (res.kind === "cancelled" && res.noticeArmed) await fireCancelNotice(env, callerName, ticket.id);
  return res;
}

export function cleanNote(v: unknown, max = 300): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Fire-and-forget cancel-notice hop to `internal-reservation-call-place`.
 * Callers that set notice_state='pending' via `cancelTicket` should invoke this
 * once; the reservation-retries cron is the safety net if the hop is lost.
 */
export async function fireCancelNotice(
  env: EFEnv,
  callerName: string,
  reservationId: string,
): Promise<void> {
  await invokeInternalCaller(
    env,
    callerName,
    "internal-reservation-call-place",
    { reservation_id: reservationId, intent: "cancel_notice" },
  );
}
