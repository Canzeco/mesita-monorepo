// internal-reservation-call-place · the cancellation notice (legs 5/6),
// split from call-legs.ts (MESITA-7036). Every ticket write is guarded by
// the run's run_id (call-leg-io.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { placeOutboundCall } from "../integrations/elevenlabs/elevenlabs.ts";
import { deferToCallableHour } from "./reservation-callback.ts";
import { readListed } from "./place-reservable.ts";
import { classifyPlacementFailure, noticeNextAt, outageRetryAt } from "./reservation-run.ts";
import { callLengthOverride, legDynamicVariables, type ReservationLegVars } from "./reservation-legs.ts";
import { writeReservation } from "./reservation-doc.ts";
import type { NoticeKind, ReservationAttempt } from "./reservation-shape.ts";
import { failedEntry, openEntry } from "./call-log.ts";
import { bumpPlaceCalls, guardedRecord, OrphanedRunError, releasePlaceCall, resolveLines } from "./call-leg-io.ts";


// Legs 5/6 · the cancellation notice — tell the side that DIDN'T cancel.
// place_cancel → a1 rings the place to release the held table (five
// minutes apart, open or closed, cap 2); guest_cancel → a2 rings the guest (guest ladder,
// cap 3). Delivery: a place-side voicemail counts (it's the place's own line);
// a GUEST voicemail does NOT — one more ladder rung fires before we claim the
// guest was told (eng-review 2026-08-04). Platform failures park on the
// outage clock without consuming notice attempts. Exhausted → 'failed',
// visible in the admin needs-attention filter.
export async function runCancelNotice(input: {
  admin: SupabaseClient;
  reservationId: string;
  runId: string;
  key: string;
  kind: NoticeKind;
  attemptsDone: number;
  /** The notice's log so far; this call adds its row. */
  priorLog: ReservationAttempt[];
  outageRetries: number;
  toNumber: string;
  agentId: string;
  legVars: ReservationLegVars;
  placeTz: string;
  reservedAtIso: string;
  projectId: string;
  placeCallCap: number;
  guestNotify: "call" | "app";
  /** Place side only: "offer_release" frees the options the place held
   *  for an offer nobody took (MESITA-3630); "offer_taken" says which one
   *  the guest took and frees the rest (MESITA-5918); else "cancellation". */
  placeContext?: "cancellation" | "offer_release" | "change_declined" | "offer_taken";
  /** The offers, spoken — for "offer_release"; the ones left, for
   *  "offer_taken". */
  alternativesText?: string;
}): Promise<void> {
  const { admin, reservationId } = input;
  const record = (patch: Record<string, unknown>) =>
    guardedRecord(admin, reservationId, input.runId, patch);
  // change_declined and offer_taken are place-side too: a1 tells the place
  // the guest kept the original table (MESITA-4073) or which offered time
  // the guest took (MESITA-5918), paced like a release.
  const isPlaceSide = input.kind !== "guest_cancel";
  const paceKind = isPlaceSide ? "place_cancel" : "guest_cancel";
  const who = isPlaceSide ? "place" : "guest";
  // The note every step of this leg writes; a pick's notice says what it is.
  const label = input.kind === "offer_taken" ? "offer-taken notice (place)" : `cancel notice (${who})`;
  // guest_cancel wire kind = tell the GUEST the place cancelled (leg 6).
  if (!isPlaceSide && input.guestNotify === "app") {
    await record({
      notice_state: "skipped",
      notice_next_at: null,
      last_call_state: "cancel notice (guest) — guest prefers app-only; no call",
    });
    return;
  }
  // A place that was archived or closed since the ticket was made is never
  // rung (MESITA-6605): the notice is skipped, not paid for. A failed read
  // does not block the notice.
  if (isPlaceSide) {
    const listed = await readListed(admin, input.projectId);
    if (!listed.error && !listed.listed) {
      await record({
        notice_state: "skipped",
        notice_next_at: null,
        last_call_state: `${label} — the place is no longer listed; no call`.slice(0, 200),
      });
      return;
    }
  }
  const n = input.attemptsDone + 1;
  const reservedAt = input.reservedAtIso ? new Date(input.reservedAtIso) : null;
  // `result`, when a call was actually attempted, is its log row's code.
  const park = async (failNote: string, result?: string) => {
    const next = noticeNextAt(paceKind, n, input.placeTz, reservedAt);
    const patch: Record<string, unknown> = next
      ? {
        notice_attempts: n,
        notice_state: "scheduled",
        notice_next_at: next.at.toISOString(),
        last_call_state: `${label} — ${failNote} — ${next.reason}`.slice(0, 200),
      }
      : {
        notice_attempts: n,
        notice_state: "failed",
        notice_next_at: null,
        last_call_state:
          `${label} NOT delivered after ${n} call${n === 1 ? "" : "s"} — needs attention`
            .slice(0, 200),
      };
    await record(
      result
        ? { ...patch, notice_log: failedEntry(input.priorLog, result, `${label} — ${failNote}`) }
        : patch,
    );
  };
  // Platform outage: the other side never heard a ring — retry on the outage
  // clock, attempt NOT charged. Budget spent → failed (badge-visible); a
  // cancelled ticket has no natural expiry, so the outage cap is the bound.
  const outagePark = async (why: string) => {
    const next = outageRetryAt(input.outageRetries);
    if (next) {
      await record({
        outage_retries: input.outageRetries + 1,
        notice_state: "scheduled",
        notice_next_at: next.at.toISOString(),
        last_call_state: `${label} — ${why} — ${next.reason}`.slice(0, 200),
      });
    } else {
      await record({
        notice_state: "failed",
        notice_next_at: null,
        last_call_state: `${label} — ${why} — outage persisted; needs attention`
          .slice(0, 200),
      });
    }
  };
  try {
    // A guest is not rung outside 09:00–22:00 (MESITA-4145); the cron wakes
    // the parked notice. A place's notice rings open or closed (MESITA-5009:
    // only the booking retries read opening hours, MESITA-5563).
    if (!isPlaceSide) {
      const quiet = deferToCallableHour(new Date(), input.placeTz);
      if (quiet.deferred) {
        await record({
          notice_state: "scheduled",
          notice_next_at: quiet.at.toISOString(),
          last_call_state: "cancel notice (guest) — waiting for 09:00".slice(0, 200),
        });
        return;
      }
    }
    if (isPlaceSide) {
      const calls = await bumpPlaceCalls(admin, input.projectId, input.placeTz);
      if (calls !== null && calls > input.placeCallCap) {
        await record({
          notice_state: "scheduled",
          notice_next_at: new Date(Date.now() + 6 * 3600_000).toISOString(),
          last_call_state:
            `${label} — daily place-call cap (${input.placeCallCap}) reached — deferred`
              .slice(0, 200),
        });
        return;
      }
    }
    const lines = await resolveLines(input.key);
    if (!lines.ok) {
      if (isPlaceSide) await releasePlaceCall(admin, input.projectId, input.placeTz);
      await park(`line resolution failed: ${lines.error}`);
      return;
    }
    const call = await placeOutboundCall(input.key, {
      maxDurationSecs: callLengthOverride(input.legVars.maxCallMinutes),
      agentId: input.agentId,
      agentPhoneNumberId: isPlaceSide ? lines.placeLineId : lines.guestLineId,
      toNumber: input.toNumber,
      // "cancelled_by_venue" and "offer_release" are wire keys the a2 / a1
      // prompts read (_shared/reservations/reservationist/); they change only with a sync.
      dynamicVariables: legDynamicVariables(input.legVars, {
        callContext: isPlaceSide ? (input.placeContext ?? "cancellation") : "cancelled_by_venue",
        placeAlternatives: isPlaceSide ? input.alternativesText ?? "" : "",
      }),
    });
    if (!call.ok) {
      if (isPlaceSide) await releasePlaceCall(admin, input.projectId, input.placeTz);
      if (classifyPlacementFailure(call.httpStatus) === "platform") {
        await outagePark(`not placed (HTTP ${call.httpStatus ?? "network"})`);
      } else {
        await park(`call failed: ${call.error}`, `placement failed: ${call.error}`);
      }
      return;
    }
    if (!call.conversationId) {
      await park("call placed without a conversation id", "unknown");
      return;
    }
    // Placed; notice_state stays 'running' until the outcome arrives by
    // message (_shared/reservations/reservation-call-outcome.ts).
    await record({
      notice_conversation_id: call.conversationId,
      notice_log: openEntry(input.priorLog, call.conversationId),
      last_call_state: `${label} — ringing`,
    });
  } catch (e) {
    if (e instanceof OrphanedRunError) return; // ticket moved on — stop quietly
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        notice_state: "failed",
        notice_next_at: null,
        last_call_state: `${label} crashed: ${
          e instanceof Error ? e.message : "run crashed"
        }`.slice(0, 200),
      },
      match: { run_id: input.runId },
    });
  }
}
