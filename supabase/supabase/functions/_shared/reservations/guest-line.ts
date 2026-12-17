// Mesita Line's guest lane (MESITA-7188): a guest phones Mesita's one number,
// and Inbound from Any (a3) books, reads and cancels their tables.
//
// Who the guest is comes from the caller id, never from what they say, as for
// a place (who-is-calling.md). A number is a guest only when it is the
// VERIFIED phone (consumers.phone equal to the Auth phone the guest proved by
// SMS) of exactly ONE live account. A number on two or more accounts is a
// shared line (an office, a home): it is nobody, so nothing is read or booked
// for it. Every tool re-derives the guest from the caller id on the server.
//
// ANYONE CAN BOOK (MESITA-7191; Pato, 2026-12-16: "Let anyone book"). A caller
// who is no guest books under the first and last name they give; the table
// hangs off an account the line makes for the number (line-account.ts).
// decision: the place is rung first and the caller after it, as for every
// phone booking; that call back is where they confirm or cancel. A caller id
// can be faked, so until the number is proved by SMS nothing is read,
// confirmed or cancelled for it: the app does that, signed in with the number.
// decision: a hidden number, or one in a country Mesita does not ring, cannot
// book: nobody could be called back.
//
// CLOSED TO BOOKINGS (MESITA-7235): a phone booking's answer was a call back,
// and Mesita calls no guest now (guest-calls.ts). The line says so and points
// to the app; reading and cancelling one's own tables still work.
//
// Writes go through the guest's own doors, never a door of the line's: a booking is
// createReservation (caps, hours, one live table per place, the test guest's
// limit), a cancel is cancelAsGuest. A phone booking asks for the answer by
// phone, so Outbound to Place (a1) rings the place and Outbound to Guest (a2)
// rings the guest back, both from the same number.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { User } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { placeZone, zonedInstant, zoneDay } from "../core/local-time.ts";
import { checkTestGuest, refuseOutsideTestPlace } from "../core/test-guest.ts";
import { callBackPhone, lineAccount } from "../consumers/line-account.ts";
import { phoneVerified } from "../consumers/sign-in-code.ts";
import { readPlaces } from "../places/place-read.ts";
import { isPlaceProfileReady } from "../places/place-state.ts";
import { chatToolDeps } from "../discovery/chat-wiring.ts";
import { CHAT_PLACE_COLUMNS, type ChatPlaceRow, type ChatToolState, runChatTool } from "../discovery/chat-tools.ts";
import {
  cancelAsGuest,
  cancelRefusalReply,
  cleanNote,
  lineEndingPattern,
  phoneTail,
  sameLine,
  speakable,
  ticketByCode,
  type TicketRow,
} from "./agent-tools.ts";
import { ticketSelect } from "./reservation-doc.ts";
import { withLegs } from "./reservation-legs-read.ts";
import { fromPlaceIdRow } from "../places/place-id.ts";
import { esDate, esTime } from "./es-speak.ts";
import { isBeyondBookingHorizon } from "./reservation-bounds.ts";
import { guestCalls } from "./guest-calls.ts";
import { slotInHours } from "./reservation-hours.ts";
import { isListed, isReservable } from "./place-reservable.ts";
import { resolveDay, resolveMinutes } from "./reservation-search.ts";
import { readCreateInput } from "./reservation-book-input.ts";
import { createReservation } from "./reservation-book.ts";
import { guestCancelUntilOf } from "./reservation-guest-cancel.ts";

// ── Who is calling ───────────────────────────────────────────────────────────

type LineGuest = { id: string; first_name: string; last_name: string; phone: string };

type GuestCandidate = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  /** The phone the guest proved by SMS (Auth), or null. */
  auth_phone: string | null;
};

/**
 * The one guest behind a caller id, or why there is none. Pure: the reads are
 * the caller's. `tail` is the caller's last 10 digits.
 *   none    no live account has this number as its verified phone
 *   shared  two or more do (MESITA-7161: a shared line is nobody)
 */
export function pickLineGuest(
  tail: string,
  candidates: GuestCandidate[],
): { kind: "guest"; guest: LineGuest } | { kind: "none" } | { kind: "shared" } {
  const verified = candidates.filter((c) => sameLine(c.phone, tail) && phoneVerified(c.phone, c.auth_phone));
  if (verified.length === 0) return { kind: "none" };
  if (verified.length > 1) return { kind: "shared" };
  const g = verified[0];
  return {
    kind: "guest",
    guest: { id: g.id, first_name: (g.first_name ?? "").trim(), last_name: (g.last_name ?? "").trim(), phone: g.phone ?? "" },
  };
}

/** Reads the live accounts whose saved phone ends in `tail`, with the phone
 *  each one proved to Auth. */
async function guestCandidates(admin: SupabaseClient, tail: string): Promise<GuestCandidate[]> {
  if (!/^\d{10}$/.test(tail)) return [];
  const { data, error } = await admin
    .from("consumers")
    .select("id, first_name, last_name, phone")
    .is("deleted_at", null)
    .filter("phone", "match", lineEndingPattern(tail))
    .limit(5);
  if (error) throw new Error(`guest line lookup failed: ${error.message}`);
  const rows = (data ?? []) as Array<Omit<GuestCandidate, "auth_phone">>;
  return await Promise.all(rows.map(async (r) => {
    const { data: u, error: unread } = await admin.auth.admin.getUserById(r.id);
    // A guest whose proof cannot be read is not a stranger: say so, never
    // book them a second account (MESITA-7191).
    if (unread) throw new Error(`guest line auth unread: ${unread.message}`);
    return { ...r, auth_phone: u?.user?.phone || null };
  }));
}

/** The guest behind `tail`, or null (none or shared). */
async function lineGuest(admin: SupabaseClient, tail: string): Promise<LineGuest | null> {
  const picked = pickLineGuest(tail, await guestCandidates(admin, tail));
  return picked.kind === "guest" ? picked.guest : null;
}

/** Who may book on this call: a guest by their own account, anyone else by the
 *  number that can be rung back. */
type LineCaller =
  | { kind: "guest"; guest: LineGuest }
  | { kind: "new"; phone: string }
  | { kind: "refused"; code: "hidden" | "country" };

async function lineCaller(admin: SupabaseClient, callerPhone: unknown): Promise<LineCaller> {
  const guest = await lineGuest(admin, phoneTail(callerPhone));
  if (guest) return { kind: "guest", guest };
  const back = callBackPhone(callerPhone);
  return "phone" in back ? { kind: "new", phone: back.phone } : { kind: "refused", code: back.refused };
}

const CALLER_REFUSED_SAY = {
  hidden: "No veo el número desde el que llama, y Mesita le tiene que llamar de vuelta. Llame sin ocultar su número, o pida la mesa en la app de Mesita.",
  country: "Mesita no puede llamar de vuelta a ese número. Pida la mesa en la app de Mesita.",
} as const;

/** A table is asked for in the app, where its answer arrives. */
const BOOK_IN_APP_SAY = "Por teléfono ya no pedimos mesas. Pídala en la app de Mesita: ahí mismo le llega la respuesta.";

const callerRefused = (code: "hidden" | "country") => json({ ok: false, code: `caller_${code}`, say: CALLER_REFUSED_SAY[code] }, 403);

const TICKET_SELECT =
  "id, run_id, reference_code, reserved_at, party_size, state, notes, is_test, place_id, consumer_id, reported_verdict, alternatives, consumer_confirmed_at, negotiation_rounds, guest_first_name, guest_last_name, modification_of, notice_state, attempts_state";

/** The guest's live tables, soonest first, as the agents speak them. */
async function upcomingOfGuest(admin: SupabaseClient, consumerId: string) {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data, error } = await admin
    .from("reservations")
    .select(ticketSelect(TICKET_SELECT))
    .eq("consumer_id", consumerId)
    .in("status", ["pending", "confirmed"])
    .gte("reserved_at", since)
    .order("reserved_at", { ascending: true })
    .limit(8);
  if (error) throw new Error(`guest tables unread: ${error.message}`);
  const rows = (await withLegs(admin, (data ?? []) as unknown as Record<string, unknown>[], TICKET_SELECT))
    .map((r) => fromPlaceIdRow(r) as TicketRow);
  const ids = [...new Set(rows.map((r) => r.place_id))];
  const { data: places } = ids.length
    ? await readPlaces(admin, "id, name, timezone, lng", { raw: true }).in("id", ids)
    : { data: [] };
  const byId = new Map(((places ?? []) as Array<{ id: string; name: string | null; timezone?: unknown; lng?: unknown }>).map((p) => [p.id, p]));
  return rows.map((r) => {
    const p = byId.get(r.place_id);
    return speakable(r, p?.name ?? "(sin nombre)", placeZone(p ?? null));
  });
}

/** agent-caller-identify, expect "guest": 200 with the guest and their live
 *  tables, or 404 (nobody: no account, or a shared number). */
export async function identifyGuest(admin: SupabaseClient, tail: string): Promise<Response> {
  const picked = pickLineGuest(tail, await guestCandidates(admin, tail));
  if (picked.kind !== "guest") {
    return json({ ok: false, kind: "unknown", reason: picked.kind === "shared" ? "number on several accounts" : "not a Mesita account's number" }, 404);
  }
  const g = picked.guest;
  return json({
    ok: true,
    kind: "guest",
    guest: {
      first_name: g.first_name || null,
      last_name: g.last_name || null,
      tables: await upcomingOfGuest(admin, g.id),
    },
  });
}

const NOT_A_GUEST = () =>
  json({ ok: false, code: "not_a_guest", say: "Para cancelar, entre a la app de Mesita con el número con el que pidió la mesa." }, 403);

// ── When ─────────────────────────────────────────────────────────────────────

export type Slot = { date: string; time: string; date_es: string; time_es: string; iso: string };
type SlotProblem = { code: "no_day" | "no_hour" | "which_hour" | "passed" | "too_far" | "closed"; say: string; options?: string[] };

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * The day and hour a caller said → one instant at the place, judged as the
 * booking door judges it (future, within a month, inside the hours). A 24-hour
 * "HH:mm" is exact; a spoken hour may be a.m. or p.m. ("a las 8"), and when
 * both fit the place, the caller is asked which.
 */
export function resolveSlot(
  place: Record<string, unknown>,
  dateRaw: string,
  timeRaw: string,
  now: Date,
): Slot | SlotProblem {
  const zone = placeZone(place as { timezone?: unknown; lng?: unknown });
  const day = dateRaw.trim() ? resolveDay(dateRaw, now, zone) : null;
  if (!day) return { code: "no_day", say: "¿Para qué día?" };
  const exact = timeRaw.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  const mins = exact ? [Number(exact[1]) * 60 + Number(exact[2])] : resolveMinutes(timeRaw);
  if (mins.length === 0) return { code: "no_hour", say: "¿A qué hora?" };
  const at = mins.map((m) => ({ m, at: zonedInstant(day, hhmm(m), zone) })).filter((x) => x.at && !Number.isNaN(x.at.getTime())) as Array<{ m: number; at: Date }>;
  const future = at.filter((x) => x.at.getTime() > now.getTime());
  if (future.length === 0) return { code: "passed", say: "Esa hora ya pasó. ¿Para cuándo la quiere?" };
  const near = future.filter((x) => !isBeyondBookingHorizon(x.at, now, zone));
  if (near.length === 0) return { code: "too_far", say: "Solo puedo pedir mesa para el próximo mes. ¿Para cuándo la quiere?" };
  const open = near.filter((x) => slotInHours(place.hours, zone, x.at) !== false);
  if (open.length === 0) return { code: "closed", say: "A esa hora el lugar no recibe reservaciones. ¿Le pido a otra hora?" };
  if (open.length > 1) {
    return {
      code: "which_hour",
      say: `¿A las ${esTime(open[0].at.toISOString(), zone)} o a las ${esTime(open[1].at.toISOString(), zone)}?`,
      options: open.map((x) => hhmm(x.m)),
    };
  }
  const iso = open[0].at.toISOString();
  return { date: zoneDay(open[0].at, zone), time: hhmm(open[0].m), date_es: esDate(iso, zone), time_es: esTime(iso, zone), iso };
}

export function isSlot(s: Slot | SlotProblem): s is Slot {
  return "iso" in s;
}

// ── Which place ──────────────────────────────────────────────────────────────

const takesTables = (row: ChatPlaceRow) =>
  isListed(row as never) && isReservable(row as never) && isPlaceProfileReady(row.content_state);

/**
 * agent-guest-place-find: the place a guest named, by Memo's own name search
 * (Google's name, kept where Mesita holds the place), at most 3, and for the
 * first one that takes tables, the day and hour resolved there.
 */
export async function findPlaceForGuest(
  admin: SupabaseClient,
  callerPhone: unknown,
  ask: { place_name: string; date: string; time: string; party_size: number | null },
): Promise<Response> {
  if (!guestCalls.open) return json({ ok: true, found: false, say: BOOK_IN_APP_SAY });
  const caller = await lineCaller(admin, callerPhone);
  if (caller.kind === "refused") return callerRefused(caller.code);
  const guest = caller.kind === "guest" ? caller.guest : null;
  if (ask.place_name.length < 2) return json({ ok: false, code: "no_name", say: "¿En qué lugar quiere la mesa?" }, 400);
  const deps = await chatToolDeps(admin, guest?.id ?? null, null, Deno.env.get("OPENAI_KEY") ?? "");
  const state: ChatToolState = { places: new Map(), proposal: null, googleCalls: 0 };
  const found = await runChatTool(deps, state, "find_place", { name: ask.place_name }) as { places?: Array<{ place_id: string }> };
  const rows = (found.places ?? []).slice(0, 3).flatMap((p) => state.places.get(p.place_id) ?? []);
  if (rows.length === 0) {
    return json({ ok: true, found: false, say: "No encuentro ese lugar en Mesita." });
  }
  const now = new Date();
  const places = rows.map((r) => ({
    place_id: r.id,
    name: String(r.name ?? ""),
    address: typeof r.address === "string" ? r.address.slice(0, 140) : null,
    takes_reservations: takesTables(r),
  }));
  const first = rows.find(takesTables);
  const slot = first ? resolveSlot(first, ask.date, ask.time, now) : null;
  return json({
    ok: true,
    found: true,
    places,
    best: first ? first.id : null,
    ...(slot && isSlot(slot) ? { slot: { date: slot.date, time: slot.time, date_es: slot.date_es, time_es: slot.time_es } } : {}),
    ...(slot && !isSlot(slot) ? { slot_problem: slot } : {}),
    ...(first ? {} : { say: "Ese lugar no recibe reservaciones por Mesita." }),
    party_size: ask.party_size,
    table_name: guest ? [guest.first_name, guest.last_name].filter(Boolean).join(" ") || null : null,
  });
}

// ── Book ─────────────────────────────────────────────────────────────────────

/** One booking per call and place and time: a retried tool call replays the
 *  ticket it already made (MESITA-3619's request_id), never a second one. */
export async function lineRequestId(conversationId: string, placeId: string, iso: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mesita-line|${conversationId}|${placeId}|${iso}`)));
  const h = [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** What the agent says for each refusal of the booking door. */
const BOOK_REFUSED_SAY: Record<string, string> = {
  already_reserved: "Ya tiene una reservación en ese lugar. Puedo cancelarla si quiere pedir otra.",
  reservation_limit_reached: "Ya llegó al límite de reservaciones por ahora. Puede ver sus reservaciones en la app de Mesita.",
  reservations_off: "Ese lugar no recibe reservaciones por Mesita en este momento.",
  place_closed: "A esa hora el lugar no recibe reservaciones. ¿Le pido a otra hora?",
  name_required: "¿A nombre de quién, con nombre y apellido?",
  profile_not_ready: "Ese lugar todavía no recibe reservaciones por Mesita.",
  place_not_found: "No encuentro ese lugar en Mesita.",
  test_guest: "Esta es una cuenta de prueba: solo puede reservar en el lugar de prueba.",
  account_deleted: "Esa cuenta de Mesita ya no está activa.",
};
/** The same, to a number nobody proved: nothing about its tables beyond the
 *  refusal itself, and no cancel by phone. */
const BOOK_REFUSED_SAY_NEW: Record<string, string> = {
  ...BOOK_REFUSED_SAY,
  already_reserved: "Con este número no puedo pedir otra mesa en ese lugar. En la app de Mesita, con este mismo número, ve y cancela lo que haya pedido.",
  reservation_limit_reached: "Con este número ya no puedo pedir más mesas por ahora.",
};
const BOOK_FAILED_SAY = "No pude pedir la mesa en este momento. Inténtelo de nuevo en un rato o desde la app de Mesita.";

/**
 * agent-guest-reservation-create: books the table the caller said yes to,
 * through the app's own door, for a guest's account or the line's own for
 * this number. The answer comes back by phone (a2), and in the app, as for
 * any booking.
 */
export async function bookForGuest(
  env: EFEnv,
  admin: SupabaseClient,
  callerPhone: unknown,
  ask: {
    place_id: string;
    date: string;
    time: string;
    party_size: number;
    first_name: string;
    last_name: string;
    notes: string;
    seating: string;
    conversation_id: string;
  },
): Promise<Response> {
  if (!guestCalls.open) return json({ ok: false, code: "book_in_app", say: BOOK_IN_APP_SAY }, 409);
  const caller = await lineCaller(admin, callerPhone);
  if (caller.kind === "refused") return callerRefused(caller.code);
  const known = caller.kind === "guest" ? caller.guest : null;
  const refusedSay = known ? BOOK_REFUSED_SAY : BOOK_REFUSED_SAY_NEW;
  const firstName = ask.first_name || known?.first_name || "";
  const lastName = ask.last_name || known?.last_name || "";
  // Before an account is made for a caller who gave no whole name.
  if (!known && !(firstName && lastName)) return json({ ok: false, code: "name_required", say: BOOK_REFUSED_SAY.name_required }, 400);
  const { data: place, error } = await readPlaces(admin, CHAT_PLACE_COLUMNS, { guestVisible: true }).eq("id", ask.place_id).maybeSingle();
  if (error) return json({ ok: false, error: error.message, say: BOOK_FAILED_SAY }, 500);
  if (!place) return json({ ok: false, code: "place_not_found", say: BOOK_REFUSED_SAY.place_not_found }, 404);
  const row = place as ChatPlaceRow;
  const slot = resolveSlot(row, ask.date, ask.time, new Date());
  if (!isSlot(slot)) return json({ ok: false, ...slot }, 409);

  const input = readCreateInput({
    project_id: row.id,
    reserved_at: slot.iso,
    party_size: ask.party_size,
    notes: ask.notes || undefined,
    first_name: firstName,
    last_name: lastName,
    // The guest phoned: the answer comes back by phone, from the same number.
    consumer_notify: "call",
    confirm_notify: "call",
    // A caller with no account is rung on the number they called from; a
    // guest's is their account's, read when the call is placed.
    ...(caller.kind === "new" ? { consumer_phone: caller.phone } : {}),
    request_id: await lineRequestId(ask.conversation_id || crypto.randomUUID(), row.id, slot.iso),
    seating: ask.seating || "any",
  });
  if (input instanceof Response) {
    const b = await input.json() as { error?: string; code?: string };
    return json({ ok: false, code: b.code ?? "bad_request", error: b.error, say: BOOK_FAILED_SAY }, 400);
  }

  let guest: { id: string; phone: string };
  try {
    guest = caller.kind === "guest"
      ? caller.guest
      : { id: await lineAccount(admin, caller.phone, { first: firstName, last: lastName }), phone: caller.phone };
  } catch (err) {
    return json({ ok: false, code: "error", error: errorMessage(err), say: BOOK_FAILED_SAY }, 500);
  }
  // The test guest books only at the test place, as in the app.
  const test = await checkTestGuest(admin, guest.id, "reserve");
  const testRefused = await refuseOutsideTestPlace({ admin, testGuest: test.testGuest }, row.id);
  if (testRefused) return json({ ok: false, code: "test_guest", say: BOOK_REFUSED_SAY.test_guest }, 403);

  const user = { id: guest.id, email: null, emailLower: null, phone: guest.phone, raw: {} as User };
  const res = await createReservation({ env, admin, user }, input);
  const body = await res.json() as { ok?: boolean; code?: string; error?: string; reservation?: { reference_code?: string } ; replayed?: boolean };
  if (!body.ok) {
    const code = body.code ?? (res.status === 410 ? "account_deleted" : "error");
    return json({ ok: false, code, error: body.error, say: refusedSay[code] ?? BOOK_FAILED_SAY }, res.status >= 400 ? res.status : 500);
  }
  return json({
    ok: true,
    booked: true,
    replayed: body.replayed === true,
    reference_code: body.reservation?.reference_code ?? null,
    place_name: String(row.name ?? ""),
    date_es: slot.date_es,
    time_es: slot.time_es,
    party_size: input.partySize,
    table_name: `${input.body.first_name} ${input.body.last_name}`.trim(),
    // What happens next, for the agent to say once.
    next: known
      ? "Mesita llama al lugar ahora y le llama de vuelta con la respuesta; también le llega en la app."
      : "Mesita llama al lugar ahora y le llama de vuelta a este número con la respuesta, para que la confirme. Si entra a la app de Mesita con este número, ahí la ve y la cancela.",
  });
}

// ── Cancel ───────────────────────────────────────────────────────────────────

/**
 * agent-guest-reservation-cancel: cancels one of the calling guest's own
 * tables, through the guest's cancel door (cancelAsGuest). Another account's
 * table reads as not found, so a code tells a caller nothing.
 */
export async function cancelForGuest(
  env: EFEnv,
  admin: SupabaseClient,
  tail: string,
  code: unknown,
  reason: unknown,
): Promise<Response> {
  const guest = await lineGuest(admin, tail);
  if (!guest) return NOT_A_GUEST();
  const ticket = await ticketByCode(admin, code);
  if (!ticket || ticket.consumer_id !== guest.id) {
    return json({ ok: false, code: "not_found", say: "No encuentro esa reservación entre las suyas." }, 404);
  }
  const res = await cancelAsGuest(
    admin,
    env,
    "agent-guest-reservation-cancel",
    { ...ticket, cancel_until: await guestCancelUntilOf(admin, { ...ticket, attempts_state: ticket.attempts_state ?? null }) },
    cleanNote(reason) || "cancelada por teléfono",
  );
  if (res.kind !== "cancelled") return cancelRefusalReply(res, { reference_code: ticket.reference_code })!;
  return json({ ok: true, cancelled: true, reference_code: ticket.reference_code, place_notified: res.noticeArmed });
}
