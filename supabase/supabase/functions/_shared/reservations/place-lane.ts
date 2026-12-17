// The place lane's ticket tools: a place on Mesita's line finds, moves or
// cancels its own tables (agent-place-reservation-find, agent-place-reservation-change,
// agent-place-reservation-cancel; MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import {
  cancelGate,
  cancelRefusalReply,
  cancelTicket,
  cleanNote,
  esDate,
  esTime,
  fireCancelNotice,
  lineName,
  phoneTail,
  placeOwnsTicket,
  placesByCallerLine,
  speakable,
  ticketByCode,
  ticketsOfPlace,
  type TicketRow,
} from "./agent-tools.ts";
import { placeZone } from "../core/local-time.ts";
import { writeReservation } from "./reservation-doc.ts";
import { guestCalls } from "./guest-calls.ts";
import { judgeProposal, proposePatch } from "./reservation-change.ts";
import { notifyReservationOutcome } from "./reservation-notification.ts";
import { rankTickets, type SearchClues } from "./reservation-search.ts";
import { readPlaces } from "../places/place-read.ts";

// ── Find (agent-place-reservation-find) ───────────────────────────────────────

/** The closest tickets at the caller's place(s), best first; `tail` is 10 digits. */
export async function findForPlaceLine(
  admin: SupabaseClient,
  tail: string,
  code: string,
  clues: SearchClues,
): Promise<Response> {
  // Every place on the caller's line: one, or a group's shared desk
  // (MESITA-4143). The line speaks for all of them.
  const places = await placesByCallerLine(admin, tail);
  if (places.length === 0) {
    return json({ ok: true, verified: false, reason: "no Mesita place with this number" });
  }
  const byId = new Map(places.map((p) => [p.id, p]));

  let found: TicketRow[];
  if (code) {
    // Another line's code reads as not found — never as "not yours".
    const t = await ticketByCode(admin, code);
    found = t && byId.has(t.place_id) ? [t] : [];
  } else {
    // Each place's book from six hours ago, ranked in its own zone (a place's
    // book is small, so rank it all in code), then merged best first.
    const now = new Date();
    const ranked = (await Promise.all(places.map(async (p) =>
      rankTickets(await ticketsOfPlace(admin, p.id, 300), clues, placeZone(p), now)
    ))).flat();
    found = ranked.sort((a, b) => b.score - a.score).slice(0, 3).map((r) => r.ticket);
  }

  return json({
    ok: true,
    verified: true,
    place: { name: lineName(places) },
    found: found.length > 0,
    // Best first: the agent reads tickets[0] back to confirm.
    tickets: found.map((t) => {
      const p = byId.get(t.place_id);
      return speakable(t, p?.name ?? "", placeZone(p));
    }),
  });
}

// ── Change (agent-place-reservation-change) ───────────────────────────────────

export type ChangeBody = {
  caller_phone?: unknown;
  reference_code?: unknown;
  new_date?: unknown;
  new_time?: unknown;
  new_party_size?: unknown;
  reason?: unknown;
};

/** Puts the place's proposal on its confirmed table; the guest answers in the app. */
export async function proposeChangeForPlaceLine(
  admin: SupabaseClient,
  body: ChangeBody,
): Promise<Response> {
  const tail = phoneTail(body.caller_phone);
  // The caller's line may answer for several places (a group's shared desk,
  // MESITA-4143): the place in play is the one on that line that owns the
  // ticket; any other ticket stays not_found.
  const places = tail.length >= 10 ? await placesByCallerLine(admin, tail) : [];
  const ticket = places.length > 0 ? await ticketByCode(admin, body.reference_code) : null;
  const place = places.find((p) => p.id === ticket?.place_id) ?? places[0] ?? null;
  const zone = placeZone(place);
  const now = new Date();

  const verdict = judgeProposal(ticket, place?.id ?? null, body, zone, now);
  if (!verdict.ok) return json({ ok: false, code: verdict.code, error: verdict.error }, verdict.status);
  // judgeProposal answered not_found for a missing ticket.
  const t = ticket!;

  const write = await writeReservation(admin, {
    mode: "update",
    id: t.id,
    match: { state: "confirmed" },
    patch: proposePatch(verdict, cleanNote(body.reason), now),
    select: "id",
  });
  if (!write.ok) {
    // No row matched: the guest cancelled between the lookup and the write.
    if (write.code === "PGRST116") {
      return json({ ok: false, code: "not_confirmed", error: "this table is no longer confirmed" }, 409);
    }
    return json({ ok: false, error: write.error }, 500);
  }

  await notifyReservationOutcome(admin, {
    consumerId: t.consumer_id,
    reservationId: t.id,
    referenceCode: t.reference_code,
    outcome: "change_proposed",
    placeName: place?.name ?? null,
    placePhotos: place?.photos ?? null,
  });

  return json({
    ok: true,
    proposed: true,
    reference_code: t.reference_code,
    // What the place asked for, spoken, so a3 says it back once.
    new_date_es: verdict.next ? esDate(verdict.next.toISOString(), zone) : null,
    new_time_es: verdict.next ? esTime(verdict.next.toISOString(), zone) : null,
    new_party_size: verdict.partySize,
    guest_answers_in_app: true,
    if_declined: "the original table stands and Mesita calls the place to say so",
  });
}

// ── Cancel (agent-place-reservation-cancel) ───────────────────────────────────

export type CancelBody = {
  caller_phone?: unknown;
  reference_code?: unknown;
  reason?: unknown;
};

/** The place calls off its own table; the guest is told in the app. */
export async function cancelForPlaceLine(
  ctx: { env: EFEnv; admin: SupabaseClient },
  body: CancelBody,
): Promise<Response> {
  const { env, admin } = ctx;
  const ticket = await ticketByCode(admin, body.reference_code);
  if (!ticket) return json({ ok: false, error: "reservation not found for that reference_code" }, 404);

  const { data: placeRow } = await readPlaces(admin, "id, name, photos, phone, reservation_target", { raw: true })
    .eq("id", ticket.project_id)
    .maybeSingle();
  const place = (placeRow ?? null) as {
    id: string;
    name: string | null;
    photos: unknown;
    phone: string | null;
    reservation_target: string | null;
  } | null;
  const owns = placeOwnsTicket(place, body.caller_phone);
  if (!owns) {
    return json({
      ok: false,
      error: "caller number does not match this reservation's place",
    }, 403);
  }
  // Only a live table is called off (MESITA-5919): a declined, unreachable
  // or unresolved ticket was never the place's to hold, and a past
  // one is a no-show, not a cancel (a3's search reads the book from six
  // hours ago). Refused before any write, notification, push or call — and
  // again under the write, which lands only on a live ticket.
  const res = cancelGate(ticket.state, ticket.reserved_at, Date.now()) ??
    // Leg 6: the place calls it off, so the GUEST must hear: the notification
    // below, and a2's ring only while guests are called (guest-calls.ts).
    await cancelTicket(admin, ticket.id, "business", cleanNote(body.reason), guestCalls.open ? "guest_cancel" : null);
  if (res.kind !== "cancelled") {
    return cancelRefusalReply(res, { reference_code: ticket.reference_code })!;
  }

  await notifyReservationOutcome(admin, {
    consumerId: ticket.consumer_id,
    reservationId: ticket.id,
    referenceCode: ticket.reference_code,
    outcome: "place_cancelled",
    placeName: place?.name ?? null,
    placePhotos: place?.photos ?? null,
  });
  // Only the cancel that armed the notice rings; one already dialing on this
  // ticket is never re-armed.
  if (res.noticeArmed) await fireCancelNotice(env, "agent-place-reservation-cancel", ticket.id);

  return json({
    ok: true,
    cancelled: true,
    reference_code: ticket.reference_code,
    guest_needs_notification: true,
  });
}
