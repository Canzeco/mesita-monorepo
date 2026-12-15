// internal-reservation-call-place · the leg runners' shared plumbing, split
// from call-legs.ts (MESITA-7036): the run_id-guarded ticket write, the
// per-place daily call meter and the two calling lines.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  consumerFromNumber,
  reservationFromNumber,
  resolvePhoneNumberId,
} from "../integrations/elevenlabs/elevenlabs.ts";
import { placeCallDay } from "./reservation-run.ts";
import { writeReservation } from "./reservation-doc.ts";
import type { ReservationPatch } from "./reservation-shape.ts";

// Thrown by a guarded write whose run was orphaned (reschedule / cancel /
// console action rotated run_id). The runner must STOP — its ticket moved on,
// and a placed call can't be recalled, so the check happens before dialing.
export class OrphanedRunError extends Error {
  constructor() {
    super("run orphaned — run_id rotated");
  }
}

// Guarded ticket write: lands only while `runId` still owns the row. Zero
// rows affected (PGRST116) = another actor rotated run_id → abort the whole
// runner. Routed through the reservation write door (MESITA-1280) — id + a
// single `.eq()` match is exactly the shape `writeReservation` models.
// Only a lost guard means the run is orphaned: any other failure (a database
// hiccup after the call was placed) is retried a few times and, if it still
// fails, thrown as a plain error with the conversation id logged, so the
// runner never mistakes it for a lost run and never dials a second time
// (MESITA-6188).
const GUARDED_WRITE_DELAYS_MS = [250, 750];

function conversationIdOf(patch: Record<string, unknown>): string | null {
  for (const k of ["last_conversation_id", "callback_conversation_id", "notice_conversation_id", "reminder_conversation_id"]) {
    if (typeof patch[k] === "string") return patch[k] as string;
  }
  return null;
}

export async function guardedRecord(
  admin: SupabaseClient,
  reservationId: string,
  runId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  let lastError = "";
  for (let i = 0; i <= GUARDED_WRITE_DELAYS_MS.length; i++) {
    const result = await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: patch as ReservationPatch,
      match: { run_id: runId },
      select: "id",
    });
    if (result.ok && result.row) return;
    if (result.ok || result.code === "PGRST116") throw new OrphanedRunError();
    lastError = result.error;
    if (i < GUARDED_WRITE_DELAYS_MS.length) {
      await new Promise((r) => setTimeout(r, GUARDED_WRITE_DELAYS_MS[i]));
    }
  }
  console.error(
    `[reservation-call] guarded write failed for ${reservationId}` +
      ` (conversation ${conversationIdOf(patch) ?? "none"}): ${lastError}`,
  );
  throw new Error(`guarded write failed: ${lastError}`);
}

// Per-place daily place-call meter (abuse guard): atomic bump, returns the
// count AFTER this call. The day is the PLACE's (MESITA-3626). Failure to
// count must never block a call — the meter is a guard, not a ledger.
export async function bumpPlaceCalls(
  admin: SupabaseClient,
  projectId: string,
  placeTz: string,
): Promise<number | null> {
  const { data, error } = await admin.rpc("reservation_call_counter_bump", {
    pid: projectId,
    local_day: placeCallDay(placeTz),
  });
  if (error) {
    console.error(`[reservation-call] place-call counter failed: ${error.message}`);
    return null;
  }
  return typeof data === "number" ? data : null;
}

// Takes back one count of the place-call meter for a call that never rang
// (not placed, or no line to place it on): the meter counts calls that rang,
// not tries (MESITA-6188). Best effort: the meter is a guard, not a ledger.
export async function releasePlaceCall(
  admin: SupabaseClient,
  projectId: string,
  placeTz: string,
): Promise<void> {
  const { error } = await admin.rpc("reservation_call_counter_release", {
    pid: projectId,
    local_day: placeCallDay(placeTz),
  });
  if (error) console.error(`[reservation-call] place-call counter release failed: ${error.message}`);
}

// One line per audience: the place leg dials from the business line, the guest
// leg from the consumer line. The business line is required; the consumer line
// degrades to the business one rather than dropping a call that may matter.
export async function resolveLines(
  key: string,
): Promise<{ ok: true; placeLineId: string; guestLineId: string } | { ok: false; error: string }> {
  const phoneRes = await resolvePhoneNumberId(key, reservationFromNumber());
  if (!phoneRes.ok) return { ok: false, error: phoneRes.error };
  let guestLineId = phoneRes.id;
  const consumerLine = consumerFromNumber();
  if (consumerLine !== reservationFromNumber()) {
    const consumerRes = await resolvePhoneNumberId(key, consumerLine);
    if (consumerRes.ok) {
      guestLineId = consumerRes.id;
    } else {
      console.error(
        `[reservation-call] consumer line ${consumerLine} unresolved, ` +
          `falling back to the business line: ${consumerRes.error}`,
      );
    }
  }
  return { ok: true, placeLineId: phoneRes.id, guestLineId };
}
