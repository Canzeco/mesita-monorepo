// Shared implementation for the agent-* functions — the TWO Reservationist
// agents' mid-call server tools (plain webhook tools on the ElevenLabs
// agents; MCP deliberately unused). Each agent (fleet keys a1 and a3) has its
// own function prefixes (Outbound to Guest, a2, was removed in MESITA-7294):
//
//   agent-booker-*  a1, c2b outbound — the Booker calls the place for the
//                   guest
//   agent-caller-*  a3, inbound      — a place calls Mesita's one number from
//   agent-place-*   its saved phone; any other number is served nothing. The
//                   a4_* tool names are a3's, kept as they are.
//
// Endpoints stay THIN — one capability per EF, auth + data shaping here.
// Auth (two locks): gateway verify_jwt
// via the anon-key bearer, then `x-agent-secret` matched timing-safe against
// the agents' tool secret in Vault (agents_tool_secret, MESITA-5623).
//
// Inbound scope rule: a3's tools NEVER trust the LLM's claims — identity is
// re-derived server-side from the caller's phone number (the agent passes
// {{system__caller_id}}), and every mutation re-checks that the ticket
// belongs to that verified caller.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { phoneDigits } from "../core/phone.ts";
import { esDate, esTime } from "./es-speak.ts";
import { PLACE_ZONE_COLUMNS, placeZone, zoneDay, zonedInstant, zoneTime } from "../core/local-time.ts";
import { ticketSelect } from "./reservation-doc.ts";
import { withLegs } from "./reservation-legs-read.ts";
import { fromPlaceIdRow } from "./place-id-remap.ts";
import { guestName, ticketGuestName } from "./reservation-guest-name.ts";
import { readPlaces } from "../places/place-read.ts";

// The guest display name lives in a leaf (the engine needs it without this
// module); re-exported for the a1 and a3 tools.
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
// say: only a place's saved number, and only that place's tickets (MESITA-7159).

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
// exported here: `speakable` below is built from them, and the a1 and a3 tools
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

// ── Ticket reads ─────────────────────────────────────────────────────────────

const TICKET_SELECT =
  "id, run_id, reference_code, reserved_at, party_size, state, notes, is_test, place_id, consumer_id, reported_verdict, reported_time, alternatives, consumer_confirmed_at, guest_first_name, guest_last_name, time_window_minutes, modification_of, notice_state, attempts_state, consumer:consumers(full_name, first_name, last_name, phone)";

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
 * MESITA-3626). A place with no name is "(sin nombre)".
 */
export async function placeNames(
  admin: SupabaseClient,
  ids: string[],
): Promise<Map<string, { name: string; zone: string }>> {
  if (ids.length === 0) return new Map();
  const { data } = await readPlaces(admin, `id, name, ${PLACE_ZONE_COLUMNS}`, { raw: true })
    .in("id", ids);
  return new Map(
    ((data ?? []) as { id: string; name: string | null; timezone?: unknown; lng?: unknown }[]).map(
      (p) => [p.id, { name: p.name ?? "(sin nombre)", zone: placeZone(p) }],
    ),
  );
}

/** The shape every agent tool speaks — es-MX ready, in the place's zone. */
export function speakable(r: TicketRow, placeName: string, zone: string) {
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

export function cleanNote(v: unknown, max = 300): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
