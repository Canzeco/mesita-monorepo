// How a placed reservation call ENDS (MESITA-3618). The engine
// (internal-reservation-call-place) places a call, saves its
// conversation_id on the ticket and returns: it does not watch the call.
// The outcome arrives by message, through one door with two callers:
//
//   webhook-elevenlabs-post-call          ElevenLabs posts the finished
//                                     conversation (post_call_transcription)
//                                     or a call that never connected
//                                     (call_initiation_failure).
//   cron-reservations-retry  the fallback: a placed call with no
//                                     result yet is read ONCE per sweep (GET
//                                     the conversation), from the first sweep
//                                     after it was placed (MESITA-5564), and
//                                     applied here. Works with no webhook
//                                     secret set.
//
// Both build a CallResult and call applyCallResult. The leg is found by the
// conversation id on the ticket — last_conversation_id (a1, the place call),
// callback_conversation_id (a2, the guest call), notice_conversation_id (the
// cancellation notice), reminder_conversation_id (the reminder) — and only
// while that leg is still AWAITING that very call (attempts_state running /
// callback_state ringing / notice_state running / reminder_state ringing).
// The write is compare-and-swap on run_id + leg state + conversation id, so a
// second delivery, or the webhook racing the cron, changes nothing.
//
// The outcome rules are the ones the poller applied (same codes, same
// patches): a1's reported_verdict (agent-booker-outcome-report, mid-call)
// outranks the post-call analysis; a platform kill (error 1002) parks on the
// outage clock without charging the attempt; a voicemail on a cancel notice,
// either side, earns one more rung, and a notice nobody spoke on or a1
// reported as `machine` is not delivered (MESITA-5890). A pick's notice
// (offer_taken, MESITA-5918) where a1 reported `declined` (the place no longer
// has the time the guest took) ends the ticket unresolved and tells the guest,
// by call too when they asked for one. A notice about a live table
// (change_declined, offer_taken) that ends on a ticket cancelled while it
// dialed arms the cancel notice the cancel itself could not (MESITA-5925).
// With no verdict from
// a1, a booking call
// ends one of two ways, and both use one try while attempts remain and the
// table's time has not passed:
//   - unread: never final, no conversation id, or answered with a callee turn
//     that has text, voicemail flag or not (MESITA-5561, MESITA-5858). A
//     person may have said yes, so the row closes unknown / no_verdict and the
//     next call opens by asking whether the table is already noted
//     (unreadCallNote).
//   - no answer: picked up, and the callee has no turn with text (MESITA-5622:
//     nobody could have said yes), or a1 itself reported `machine` (MESITA-5859:
//     a phone menu or recording that talks and no person came on). The row
//     closes no_answer and the next call opens plainly.
// The guest call after a place confirms or counter-offers is parked due now
// and the engine is kicked with intent callback_retry (the cron wakes it
// within a minute if the kick is lost).
//
// Every outcome also closes the call's row in its leg's log (MESITA-5562,
// call-log.ts): when it ended, how long it lasted, the line it earned and the
// agent's summary. The row is written in the same compare-and-swap patch.
//
// Every outcome also releases the ticket's claim (MESITA-5564): claimed_at is
// the time of a call that is being dialed or is on the line, so it is cleared
// once no leg is (claimHeld). The minute sweep clears the ones a run left
// behind without passing this door.
//
// The module is split by subject (MESITA-7028): the webhook signature
// (call-signature.ts), the call result (call-result.ts), the ticket and its
// legs (call-outcome-legs.ts), the booking leg's decision
// (call-outcome-booking.ts) and the minute sweep's nets
// (call-outcome-sweep.ts), and the per-leg decision (call-outcome-decide.ts,
// MESITA-7205). This file keeps the door.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { loadReservationsConfig, type RetryConfig } from "./reservations-config.ts";
import { PLACE_ZONE_COLUMNS } from "../core/local-time.ts";
import type { ReservationPatch } from "./reservation-shape.ts";
import { readTicket, writeReservation } from "./reservation-doc.ts";
import { ticketIdByConversation } from "./reservation-legs-read.ts";
import {
  notifyReservationOutcome,
  type ReservationOutcome,
} from "./reservation-notification.ts";
import { rowPlaceId } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";
import type { CallResult } from "./call-result.ts";
import {
  AWAITING,
  awaitingLeg,
  type Leg,
  OUTCOME_TICKET_COLUMNS,
  type OutcomePlace,
  type OutcomeTicket,
} from "./call-outcome-legs.ts";
import { decideLegOutcome } from "./call-outcome-decide.ts";

// The decision (decideLegOutcome, cancelOwedAfter, the not-booked call) is
// call-outcome-decide.ts (MESITA-7205); callers keep importing it from here.
export { cancelOwedAfter, decideLegOutcome, NOT_BOOKED_STATES } from "./call-outcome-decide.ts";

// ── The door ───────────────────────────────────────────────────────────────

/** What applyCallResult needs from the world — Supabase in production
 *  (supabaseOutcomeStore), an in-memory table in the tests. */
export type OutcomeStore = {
  findByConversation(conversationId: string): Promise<OutcomeTicket | null>;
  place(placeId: string): Promise<OutcomePlace | null>;
  /** Compare-and-swap update; true when the row matched. */
  write(
    id: string,
    patch: ReservationPatch,
    match: Record<string, string>,
  ): Promise<boolean>;
  /** The retry numbers as Admin › Reservations has them now. */
  retry(): Promise<RetryConfig>;
  notify(
    t: OutcomeTicket,
    place: OutcomePlace | null,
    outcome: ReservationOutcome,
  ): Promise<void>;
  kickCallback(reservationId: string): Promise<void>;
};

type ApplyResult =
  | { applied: true; reservationId: string; leg: Leg; state: string }
  | {
    applied: false;
    reason: "unknown_conversation" | "not_awaiting" | "lost_race";
  };

/** Ids ElevenLabs issues are `conv_…`; anything else never reaches a filter. */
export function cleanConversationId(raw: unknown): string | null {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(raw)
    ? raw
    : null;
}

export async function applyCallResult(
  store: OutcomeStore,
  conversationId: string,
  result: CallResult,
  now: Date = new Date(),
): Promise<ApplyResult> {
  const t = await store.findByConversation(conversationId);
  if (!t) return { applied: false, reason: "unknown_conversation" };
  const leg = awaitingLeg(t, conversationId);
  if (!leg) return { applied: false, reason: "not_awaiting" };
  const placeId = rowPlaceId(t as unknown as Record<string, unknown>);
  const place = placeId ? await store.place(placeId) : null;
  // Only a booking call plans a next try.
  const retry = leg === "book" ? await store.retry() : undefined;
  const decision = decideLegOutcome(leg, t, result, place, now, retry);
  const a = AWAITING[leg];
  const match: Record<string, string> = {
    [a.field]: a.state,
    [a.conv]: conversationId,
  };
  if (t.run_id) match.run_id = t.run_id;
  // A notice's outcome is decided on the table's state (MESITA-5925: one
  // cancelled while it dialed owes the cancel instead), so the write lands
  // only on the state it was decided on; a cancel in between answers
  // lost_race and the cron's next read decides again.
  if (leg === "notice") match.state = t.state;
  const ok = await store.write(t.id, decision.patch, match);
  if (!ok) return { applied: false, reason: "lost_race" };
  if (decision.notify) await store.notify(t, place, decision.notify);
  if (decision.kickCallback) await store.kickCallback(t.id);
  const st = (decision.patch as Record<string, unknown>)[a.field];
  return {
    applied: true,
    reservationId: t.id,
    leg,
    state: typeof st === "string" ? st : "",
  };
}

/** The production store. `caller` names the EF for the engine kick. */
export function supabaseOutcomeStore(
  admin: SupabaseClient,
  env: EFEnv,
  caller: string,
): OutcomeStore {
  return {
    async findByConversation(id) {
      // Any of the ticket's four calls (reservation_calls.conversation_id).
      const ticketId = await ticketIdByConversation(admin, id);
      if (!ticketId) return null;
      const { row, error } = await readTicket<OutcomeTicket>(
        admin,
        ticketId,
        OUTCOME_TICKET_COLUMNS,
      );
      if (error) throw new Error(`ticket lookup failed: ${error}`);
      return row;
    },
    async place(placeId) {
      const { data, error } = await readPlaces(
        admin,
        `name, photos, hours, ${PLACE_ZONE_COLUMNS}`,
        { raw: true },
      )
        .eq("id", placeId)
        .maybeSingle();
      // A failed read must not decide the outcome on default hours.
      if (error) throw new Error(`place lookup failed: ${error.message}`);
      return (data ?? null) as OutcomePlace | null;
    },
    async write(id, patch, match) {
      const res = await writeReservation(admin, {
        mode: "update",
        id,
        patch,
        match,
        select: "id",
      });
      return res.ok && !!res.row;
    },
    async retry() {
      // A failed read answers the seed (loadReservationsConfig).
      return (await loadReservationsConfig(admin)).retry;
    },
    async notify(t, place, outcome) {
      await notifyReservationOutcome(admin, {
        consumerId: t.consumer_id,
        reservationId: t.id,
        referenceCode: t.reference_code ?? null,
        outcome,
        placeName: place?.name ?? null,
        placePhotos: place?.photos ?? null,
      });
    },
    async kickCallback(reservationId) {
      // Best-effort: the cron wakes a due callback within a minute anyway.
      const res = await invokeInternalCaller(
        env,
        caller,
        "internal-reservation-call-place",
        {
          reservation_id: reservationId,
          intent: "callback_retry",
        },
      );
      if (!res.ok) {
        console.error(
          `[call-outcome] callback kick for ${reservationId} failed: ${res.error}`,
        );
      }
    },
  };
}
