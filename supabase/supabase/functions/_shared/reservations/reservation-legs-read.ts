// Reads of a ticket's two leg tables, reservation_calls and
// reservation_changes (MESITA-7030, split from reservation-doc.ts). Nothing
// here reads or writes the reservations table itself: those stay in
// reservation-doc.ts, the door the read- and write-surface guards name.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  CALL_COLUMNS,
  CALL_FIELDS,
  type CallKind,
  type CallRow,
  CHANGE_COLUMNS,
  CHANGE_FIELDS,
  type ChangeRow,
  flattenLegs,
  movedIn,
  NOTE_FIELD,
} from "./reservation-split.ts";

// ── Reading the three tables (MESITA-5451) ──────────────────────────────────
//
// A ticket's calls and change live in reservation_calls / reservation_changes
// (reservation-split.ts). A reader asks for flat columns as before: strip the
// moved ones from the ticket select with ticketSelect, then withLegs puts
// them back from the two tables.

/** The asked-for moved fields, added to each ticket row (`select` is the
 *  caller's flat select). One read per table, by the rows' ids. */
export async function withLegs<T>(
  admin: SupabaseClient,
  rows: T[] | null | undefined,
  select: string,
): Promise<T[]> {
  const list = (rows ?? []) as unknown as Record<string, unknown>[];
  const want = movedIn(select);
  if (list.length === 0 || want.length === 0) return list as unknown as T[];
  const ids = list.map((r) => String(r.id));
  const needCalls = want.some((f) => f in CALL_FIELDS || f === NOTE_FIELD);
  const needChanges = want.some((f) => f in CHANGE_FIELDS);
  const calls: CallRow[] = [];
  const changes: ChangeRow[] = [];
  // One `.in()` per 100 ids keeps the URL short (the admin list reads 500).
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [c, ch] = await Promise.all([
      needCalls
        ? admin.from("reservation_calls").select(CALL_COLUMNS).in("reservation_id", chunk)
        : Promise.resolve({ data: [], error: null }),
      needChanges
        ? admin.from("reservation_changes").select(CHANGE_COLUMNS).in("reservation_id", chunk)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (c.error) throw new Error(`reservation_calls read failed: ${c.error.message}`);
    if (ch.error) throw new Error(`reservation_changes read failed: ${ch.error.message}`);
    calls.push(...((c.data ?? []) as unknown as CallRow[]));
    changes.push(...((ch.data ?? []) as unknown as ChangeRow[]));
  }
  return flattenLegs(list, select, calls, changes) as unknown as T[];
}

/** One kind's calls, for the cron's and the webhook's lookups; chain filters
 *  on reservation_calls columns. */
export function callsOfKind(admin: SupabaseClient, kind: CallKind) {
  return admin.from("reservation_calls").select(CALL_COLUMNS).eq("kind", kind);
}

/** The ticket a call belongs to, by the call's conversation id (any kind). */
export async function ticketIdByConversation(
  admin: SupabaseClient,
  conversationId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from("reservation_calls")
    .select("reservation_id")
    .eq("conversation_id", conversationId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`call lookup failed: ${error.message}`);
  return (data as { reservation_id?: string } | null)?.reservation_id ?? null;
}

/** Open change proposals past their deadline: their tickets' ids. */
export async function expiredChangeIds(admin: SupabaseClient, nowIso: string): Promise<string[]> {
  const { data, error } = await admin
    .from("reservation_changes")
    .select("reservation_id")
    .eq("status", "proposed")
    .lte("expires_at", nowIso);
  if (error) throw new Error(`reservation_changes read failed: ${error.message}`);
  return [...new Set((data ?? []).map((r) => String((r as { reservation_id: string }).reservation_id)))];
}

/** Ids of the tickets whose `kind` call is in `statuses` (and, when given,
 *  has / lacks a conversation id). */
export async function callTicketIds(
  admin: SupabaseClient,
  kind: CallKind,
  statuses: string[],
  conv?: "null" | "not_null",
): Promise<string[]> {
  const ids: string[] = [];
  // Paged: a bare read stops at the API's row cap and would hide the rest.
  for (let from = 0;; from += 1000) {
    let q = callsOfKind(admin, kind).in("status", statuses);
    if (conv === "null") q = q.is("conversation_id", null);
    if (conv === "not_null") q = q.not("conversation_id", "is", null);
    const { data, error } = await q.order("reservation_id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`reservation_calls read failed: ${error.message}`);
    ids.push(...(data ?? []).map((c) => String((c as unknown as CallRow).reservation_id)));
    if ((data ?? []).length < 1000) break;
  }
  return ids;
}

/** A call a human must act on, with its own note. */
export type FailedCall = { reservation_id: string; kind: string; note: string | null };

/** The calls a human must act on (Admin › Logs' Needs attention): a failed
 *  notice, guest call or reminder, or a booking run that errored. */
export async function failedCalls(admin: SupabaseClient): Promise<FailedCall[]> {
  const { data, error } = await admin
    .from("reservation_calls")
    .select("reservation_id, kind, note")
    .or(
      "and(kind.eq.notice,status.eq.failed)," +
        "and(kind.eq.attempt,status.eq.error)," +
        "and(kind.eq.callback,status.eq.failed)," +
        "and(kind.eq.reminder,status.eq.failed)",
    );
  if (error) throw new Error(`reservation_calls read failed: ${error.message}`);
  return ((data ?? []) as FailedCall[]).map((r) => ({
    reservation_id: String(r.reservation_id),
    kind: String(r.kind),
    note: typeof r.note === "string" ? r.note : null,
  }));
}

/** The order Needs attention names why a ticket is listed (the screen's
 *  whyAttention): a failed notice, a dead booking run, a failed guest call,
 *  a failed reminder. */
const ATTENTION_ORDER = ["notice", "attempt", "callback", "reminder"];

/**
 * Each listed ticket with the note of the call it is listed for (MESITA-5851):
 * the notice's or the guest call's when that call failed, not the booking
 * note the flat ticket reads by default, which is about another call. A
 * ticket with several failed calls shows the one the screen names first.
 */
export function withAttentionNotes<T extends { id: string; last_call_state?: string | null }>(
  rows: T[],
  failed: ReadonlyArray<FailedCall>,
): T[] {
  return rows.map((r) => {
    const mine = failed.filter((c) => c.reservation_id === r.id);
    const why = ATTENTION_ORDER.map((k) => mine.find((c) => c.kind === k)).find((c) => c !== undefined);
    // A failed call with no note of its own keeps the ticket's note visible.
    return why ? { ...r, last_call_state: why.note ?? r.last_call_state ?? null } : r;
  });
}
