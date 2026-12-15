// The replay guard's verdict on a duplicate event id (MESITA-5644,
// MESITA-5874), split out of connect-events.ts (MESITA-7039); shared by both
// Stripe receivers. The connect receiver's own row writes stay in
// connect-events.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EventAnswer } from "./connect-event-shape.ts";

/** How long an attempt at an event's work may run before its row is read as
 *  dead (MESITA-5874). Past an Edge Function's longest run (400 s), so a
 *  delivery still working is never run twice. */
export const EVENT_STALE_MS = 10 * 60 * 1000;

/** What a duplicate event id means, read from its replay row:
 *    replay       the work finished (processed_at set): 200, nothing runs
 *    in_progress  unprocessed, its attempt started inside EVENT_STALE_MS and
 *                 recorded no failure: another delivery is on it now. Not a
 *                 2xx, so Stripe comes back: if that attempt dies, the next
 *                 delivery runs the work
 *    rerun        unprocessed and its attempt is dead (older than the window,
 *                 or it recorded a failure, last_error): this delivery took
 *                 the row with one conditional UPDATE (received_at = now), so
 *                 of two at once one runs and the other is in_progress
 *    unreadable   the row could not be read, or is gone (a failed delivery
 *                 deleted it this moment): 500, Stripe retries
 *  Shared by both receivers; only stripe_platform_events has last_error. */
export async function duplicateVerdict(
  admin: SupabaseClient,
  table: "stripe_connect_events" | "stripe_platform_events",
  eventId: string,
  nowMs: number,
): Promise<"replay" | "in_progress" | "rerun" | "unreadable"> {
  const withError = table === "stripe_platform_events";
  const columns: string = withError ? "processed_at, received_at, last_error" : "processed_at, received_at";
  const { data, error } = await admin.from(table).select(columns).eq("id", eventId).maybeSingle();
  if (error || !data) return "unreadable";
  const row = data as unknown as { processed_at: string | null; received_at: string | null; last_error?: string | null };
  if (row.processed_at !== null) return "replay";
  const cutoff = new Date(nowMs - EVENT_STALE_MS).toISOString();
  const startedMs = row.received_at ? Date.parse(row.received_at) : NaN;
  const dead = (withError && !!row.last_error) || (Number.isFinite(startedMs) && startedMs < nowMs - EVENT_STALE_MS);
  if (!dead) return "in_progress";

  const take: Record<string, unknown> = { received_at: new Date(nowMs).toISOString() };
  if (withError) take.last_error = null;
  let q = admin.from(table).update(take).eq("id", eventId).is("processed_at", null);
  q = withError ? q.or(`last_error.not.is.null,received_at.lt.${cutoff}`) : q.lt("received_at", cutoff);
  const { data: took, error: takeErr } = await q.select("id");
  if (takeErr) return "unreadable";
  return (took ?? []).length > 0 ? "rerun" : "in_progress";
}

/** A duplicate of an event another delivery is working on right now. */
export function inProgress(eventId: string): EventAnswer {
  return { status: 409, body: { ok: false, code: "replay_in_progress", event_id: eventId } };
}
