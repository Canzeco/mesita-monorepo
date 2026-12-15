// internal-reservation-call-place · the launch gates (MESITA-5448).
//
// The pure decisions call-launch.ts takes before a launcher claims: which of
// the place's offers the guest left, whether an owed notice rings, a live-table
// notice turned into the cancel notice, and the release never dialled to a
// line that proved wrong.

import { cancelOwedAfter } from "./reservation-call-outcome.ts";
import type { FlatGuard } from "./reservation-doc.ts";
import { owedNotice, type ReservationPatch } from "./reservation-shape.ts";
import { normalizeAlternatives, type PlaceAlternative } from "./reservation-alternatives.ts";
import { placeLocalDate, placeLocalTime } from "./agent-tools.ts";

/**
 * The place's offers the guest did NOT take (MESITA-5918): the chosen one is
 * the ticket's own time now (the pick moved reserved_at onto it). An offer
 * with no date is on the day the ticket had when it was offered, which the
 * pick overwrote. So a dated offer is the taken one when its date and time
 * are the ticket's; a dateless one at the ticket's time is the taken one
 * only when no dated offer was (MESITA-5944): taking a dated D2 20:00 leaves
 * a dateless D1 20:00 untaken, and a1 tells the place to release it.
 */
export function offersNotTaken(
  alternatives: unknown,
  reservedAtIso: string,
  zone: string,
): PlaceAlternative[] {
  const day = placeLocalDate(reservedAtIso, zone);
  const time = placeLocalTime(reservedAtIso, zone);
  const offers = normalizeAlternatives(alternatives);
  const datedTaken = offers.some((a) => a.date === day && a.time === time);
  return offers.filter((a) =>
    a.time !== time || (a.date ? a.date !== day : datedTaken)
  );
}

/** Whether the engine rings the owed notice now, or why not (the gate the
 *  cancel_notice intent applies before it claims the notice). */
export function noticeGate(
  state: string,
  noticeKind: string | null,
): { ring: true } | { ring: false; why: string; moot?: boolean } {
  // The two notices about a LIVE table: the guest kept the original
  // (change_declined, MESITA-4073) or took one of the place's offered times
  // (offer_taken, MESITA-5918). Moot once the table is not confirmed;
  // on a cancelled one the engine first turns it into the cancel notice the
  // cancel owed (cancelNoticeInstead, MESITA-5927).
  if (noticeKind === "change_declined" || noticeKind === "offer_taken") {
    return state === "confirmed"
      ? { ring: true }
      : { ring: false, why: `reservation is ${state} — the ${noticeKind} notice is moot`, moot: true };
  }
  if (state === "pending" || state === "confirmed") {
    return { ring: false, why: `reservation is ${state} — no notice while live` };
  }
  if (noticeKind !== "place_cancel" && noticeKind !== "guest_cancel") {
    return { ring: false, why: "no cancellation notice owed", moot: true };
  }
  return { ring: true };
}

/** A notice that is waiting to be rung, not dialing: the only ones the engine
 *  may claim (claimNoticeLeg) or turn into another. */
const NOTICE_WAITING = ["pending", "scheduled"];

/**
 * A notice about a live table (change_declined, offer_taken) waiting on a
 * ticket that is now cancelled (MESITA-5927): the cancel landed while it was
 * claimed, so it could not arm its own notice (MESITA-5919), and the reaper
 * put the claim back unplaced, with no outcome to arm it (MESITA-5925). The
 * engine turns it into the cancel notice the cancel owed — the place when the
 * guest walked away, the guest when the place called it off — pending,
 * attempts 0, in one write guarded on what was read: the ticket still
 * cancelled, the notice still the same kind and still waiting. null = no
 * cancel owed instead.
 */
export function cancelNoticeInstead(
  t: { state: string; notice_kind: string | null; cancelled_by?: string | null },
): {
  kind: "place_cancel" | "guest_cancel";
  patch: ReservationPatch;
  match: Record<string, string>;
  guards: FlatGuard[];
} | null {
  const owed = cancelOwedAfter(t);
  if (!owed) return null;
  return {
    kind: owed,
    patch: {
      ...owedNotice(owed),
      // A pick's notice never placed (MESITA-5945): the place still holds
      // every time it offered, the taken one included, so the cancel frees
      // them all (offer_release) instead of the taken time alone.
      ...(t.notice_kind === "offer_taken" && owed === "place_cancel"
        ? { reported_verdict: "counter_offer" as const }
        : {}),
      last_call_state: `the ${t.notice_kind} notice was never placed and the table was cancelled meanwhile; ${
        owed === "place_cancel" ? "the place" : "the guest"
      } is owed the cancel notice`,
    },
    match: { state: "cancelled", notice_kind: String(t.notice_kind) },
    guards: [{ field: "notice_state", op: "in", v: NOTICE_WAITING }],
  };
}

/** The last ten digits: one number, however it was spelled. */
function phoneKey(v: unknown): string {
  return typeof v === "string" ? v.replace(/\D/g, "").slice(-10) : "";
}

/**
 * A release owed after a1 reported the line is not the place (MESITA-5924:
 * a move that reached a wrong number still owes the old table's release) is
 * never dialled to the number that just proved wrong (MESITA-5945): that call
 * tells nobody, and its "delivered" would hide a table the place still holds.
 * The notice goes to failed instead, so Admin › Logs › Needs attention shows
 * it, guarded on what was read (still a waiting place_cancel). A number that
 * changed since (the wrong-number Google refetch found another) is not the
 * wrong one: the release rings it. null = ring as usual.
 */
export function wrongLineStop(
  r: { notice_kind: string | null; reported_verdict: string | null; place_phone?: unknown },
  dial: string,
): { why: string; patch: ReservationPatch; match: Record<string, string>; guards: FlatGuard[] } | null {
  if (r.notice_kind !== "place_cancel" || r.reported_verdict !== "wrong_number") return null;
  const wrong = phoneKey(r.place_phone);
  if (wrong && wrong !== phoneKey(dial)) return null;
  const why = `the place's number ${dial || "(none)"} proved a wrong number on the last call — release not dialled; needs attention`;
  return {
    why,
    patch: { notice_state: "failed", notice_next_at: null, last_call_state: `cancel notice (place) — ${why}`.slice(0, 200) },
    match: { notice_kind: "place_cancel" },
    guards: [{ field: "notice_state", op: "in", v: NOTICE_WAITING }],
  };
}
