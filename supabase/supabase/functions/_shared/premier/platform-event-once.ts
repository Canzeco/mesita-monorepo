// The replay guard of events on Mesita's OWN Stripe account (MESITA-5672),
// shared by its two receivers: webhook-stripe-platform-event and
// webhook-stripe-payout-event (MESITA-7129). Split from platform-events.ts.
// The one writer of stripe_platform_events.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { duplicateVerdict, inProgress } from "../wallet/connect-event-replay.ts";
import { errorMessage } from "../core/errors.ts";
import { failed, ignored } from "./platform-event-deps.ts";

/** Runs an event's work once. Its id is inserted before the work and marked
 *  processed after it; a duplicate id whose work finished is a replay. A
 *  failure keeps the row, unprocessed, with why, and the next delivery runs
 *  the work again. `created` is in seconds. */
export async function oncePerPlatformEvent(
  admin: SupabaseClient,
  event: { id: string; type: string; created: number },
  nowMs: number,
  tag: string,
  work: () => Promise<EventAnswer>,
): Promise<EventAnswer> {
  const { error: insErr } = await admin.from("stripe_platform_events").insert({ id: event.id, type: event.type, created: event.created });
  if (insErr) {
    if (insErr.code !== "23505") {
      console.error("[platform-events] event_insert", tag, insErr.message);
      return failed(event, "event_insert", insErr.message);
    }
    // MESITA-5874: a delivery that died part-way, or failed, left its row
    // unprocessed. Stripe's retry is then no replay: it runs the work again.
    const verdict = await duplicateVerdict(admin, "stripe_platform_events", event.id, nowMs);
    if (verdict === "unreadable") {
      console.error("[platform-events] event_read", tag);
      return failed(event, "event_read", "the event's row could not be read");
    }
    if (verdict === "replay") {
      console.log("[platform-events] replay", tag);
      return ignored("replay");
    }
    if (verdict === "in_progress") {
      console.log("[platform-events] replay_in_progress", tag);
      return inProgress(event.id);
    }
    console.log("[platform-events] replay_unfinished", tag);
  }

  let answer: EventAnswer;
  try {
    answer = await work();
  } catch (err) {
    const message = errorMessage(err);
    console.error("[platform-events] settle_failed", tag, message);
    await noteFailure(admin, event.id, message);
    return failed(event, "settle_failed", message);
  }
  if (answer.status >= 500) {
    await noteFailure(admin, event.id, String(answer.body.error ?? answer.body.reason ?? "failed"));
    return answer;
  }
  const errorCode = typeof answer.body.error_code === "string" ? answer.body.error_code : null;
  const errorDetail = typeof answer.body.error_detail === "string" ? answer.body.error_detail.slice(0, 1000) : null;
  const { error: doneErr } = await admin.from("stripe_platform_events").update({
    processed_at: new Date().toISOString(),
    ...(errorCode ? { error_code: errorCode, error_detail: errorDetail } : {}),
  }).eq("id", event.id);
  if (doneErr) console.error("[platform-events] processed_at", tag, doneErr.message);
  console.log("[platform-events] done", tag, JSON.stringify(answer.body));
  return answer;
}

/** A failed attempt keeps its row, unprocessed, with why (MESITA-5874): the
 *  next delivery reruns it at once (duplicateVerdict), and a row still
 *  unprocessed a day later is a finding of the nightly money check
 *  (wallet_reconcile_run, stripe_event_unfinished): an event Stripe gave up
 *  on is never silent. A note that cannot be written leaves the row
 *  unprocessed all the same; the next delivery past the window reruns it. */
async function noteFailure(admin: SupabaseClient, eventId: string, why: string): Promise<void> {
  const { error } = await admin.from("stripe_platform_events").update({ last_error: why.slice(0, 500) }).eq("id", eventId).is("processed_at", null);
  if (error) console.error("[platform-events] event_note", eventId, error.message);
}
