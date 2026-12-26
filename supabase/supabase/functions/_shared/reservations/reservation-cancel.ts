// The one cancel path of a ticket: the gate every cancel door shares, the
// compare-and-swap that ends a live table, and the notice the place is owed.
// Its doors: the guest's app (reservation-guest-cancel.ts), the guest's answer
// to an offer (reservation-answer.ts) and a place's own call (place-lane.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { readTicket, writeReservation } from "./reservation-doc.ts";
import { owedNotice, type ReservationPatch } from "./reservation-shape.ts";
import { slotHasPassed } from "./reservation-bounds.ts";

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
 *  error: a3 reads it from the 409's `say`. */
const REFUSED_SAY: Record<"final" | "passed", string> = {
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
 * `notice` is 'place_cancel' when the guest walks away from a table the place
 * is holding (docs/reservations/paths-end-to-end.md). null = no call owed (the
 * ticket never got confirmed, or the place called it off itself: the app
 * tells the guest). The notice is armed only when no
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
  notice: "place_cancel" | null = null,
): Promise<CancelOutcome> {
  const live = { field: "state", op: "in" as const, v: [...LIVE_STATES] };
  const cancel = {
    state: "cancelled",
    cancelled_at: new Date().toISOString(),
    cancelled_by: by,
    outcome_note: reason ? reason.slice(0, 300) : null,
    // A cancelled ticket must never wake again as a booking —
    // and rotating run_id ORPHANS any runner mid-flight: its guarded writes
    // die on the spot instead of racing this cancel (eng-review 2026-08-04).
    attempts_state: "cancelled",
    next_attempt_at: null,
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
 * The guest walks away from their own ticket — the tail of the app's cancel
 * door (consumer-reservation-cancel). A CONFIRMED table means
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
