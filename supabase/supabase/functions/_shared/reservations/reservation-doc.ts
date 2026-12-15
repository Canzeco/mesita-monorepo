// STORAGE (MESITA-5451): the flat ReservationDoc below is one ticket across
// three tables — reservations, reservation_calls (attempt · callback ·
// notice · reminder) and reservation_changes. The map is reservation-split.ts;
// writes go through SQL reservation_write (one guarded transaction), reads
// through readTicket / withLegs.
//
// The reservation aggregate — validator + THE write door (MESITA-1280, child
// of MESITA-1247 "Mesita as documents" §C). Read and written by the live
// Reservationist agent fleet (a1, a2, a3 on ElevenLabs, elevenlabs/fleet.json)
// mid-call, not just by form submits.
//
// THE WRITE SURFACE: every write of reservations is an insert or an update
// (no `.delete(`/`.upsert(`), made in this file (MESITA-5448) through
// writeReservation below or validateReservationPatch directly (see below for
// why some writes don't use writeReservation), plus a closed account's name
// and phone coming off its bookings (delete-history-free.ts, MESITA-6169).
// `_shared/guards/write-surface.test.ts` pins the list.
//
// THE TWO-BELT PATTERN (StampableCrenupStep, crenup-report.ts; consumer-doc.ts
// is the first aggregate to apply it — same shape here):
//   Belt 1 — TypeScript. ReservationWriteArgs.patch IS ReservationPatch (a
//     closed key set), not Record<string, unknown> — a misspelled or retired
//     field name fails to compile at every call site that builds the patch as
//     a typed literal or variable.
//   Belt 2 — runtime. validateReservationPatch re-checks the same closed key
//     set (HTTP JSON and agent-tool JSON both arrive with no compiler) plus
//     the shape and cross-field invariants below. A malformed patch never
//     reaches Postgres.
//
// THE INVARIANTS, and why each is real (not invented):
//   - state, if set, is one of the reservation_state enum's 6 values
//     (pending/confirmed/declined/cancelled/unreachable/unresolved) — the
//     exact Postgres enum type, read live via pg_enum. `no_show` had no
//     writer and leaves the enum in MESITA-2144.
//   - party_size, if set, is a whole number 1–10 — the exact DB CHECK
//     (reservations_party_size_check: party_size between 1 and 10, MESITA-3622).
//   - consumer_notify, if set, is 'call' | 'app' — the exact DB CHECK
//     (reservations_consumer_notify_check).
//   - reference_code, if set, matches ^\d{8}$ — not a DB CHECK (the column is
//     plain text; a unique index is what turns a collision into 23505), but
//     the ONLY generator (_shared/reservations/reservation-code.ts's generateReservationCode)
//     produces exactly this shape and the ONE lookup (agent-tools.ts's
//     ticketByCode) requires it — enforcing today's sole producer/consumer
//     contract, the same move consumer-doc-patch.ts made for `code`.
//   - reported_verdict, if set, is one of the 6 values of VERDICTS
//     (place-call-report.ts), the list agent-booker-outcome-report accepts
//     (confirmed/counter_offer/declined/unreachable/wrong_number/machine) —
//     not a DB CHECK (plain text column), but the booker's report enforces
//     exactly this set; the validator holds every other writer to it rather
//     than leaving the column wide open.
//   - attempts_state / callback_state / notice_state / notice_kind /
//     cancelled_by, if set, are each one of the values actually assigned
//     anywhere in the codebase today (grepped literal-by-literal across every
//     write call site) — again code law, not a DB CHECK, on plain text
//     columns with NOT NULL defaults ('idle'/'none'/'none' respectively).
//   - alternatives, if set, is an array of the structured
//     {time, date?, note?} shape _shared/reservations/reservation-alternatives.ts already
//     normalizes every write into (see its header: prose-string entries were
//     retired because nothing could tell a place's own offer from a new
//     guest idea).
//   - attempts / callback_log / notice_log / reminder_log, if set, are each an
//     array of ReservationAttempt ({n, started_at, conversation_id, result}
//     plus the optional ended_at, duration_secs, outcome, summary): one row
//     per call (call-log.ts). The call engine opens a row when it dials and
//     reservation-call-outcome.ts closes it.
//
// WHAT THIS VALIDATOR DELIBERATELY DOES NOT DO: couple `state` to
// `reported_verdict`/`alternatives`/`outcome_note` in one invariant. Those
// three are written mid-call by agent-booker-outcome-report WITHOUT flipping
// state (state transitions are owned by the call engine,
// internal-reservation-call-place) — but OTHER legitimate patches
// (agent-confirmer-reservation-confirm, consumer-reservation-update's
// reschedule reset) DO set state and
// reported_verdict together in the same write. There is no single rule that
// covers both truths, so this validator type-checks each field independently
// and leaves the "which fields travel together" decision where it already
// correctly lives: in each EF's own business logic, not in the shape guard.
//
// CHANNEL SHAPE: place_phone/consumer_phone are validated as flat nullable
// strings, on purpose — reservations stores PRE-RESOLVED phone numbers
// for this one ticket's calls, not the place's own {channel,value}+fallbacks[]
// contact configuration (that shape lives on place_profiles.reservation_channel /
// reservation_target, the place aggregate's concern, not this one's).
//
// THE CALL ENGINE (internal-reservation-call-place, its legs in
// call-legs.ts and its call-leg-*.ts siblings) writes through this door too.
// Its run writes go through call-leg-io.ts `guardedRecord`: writeReservation with `match: { run_id }`, a
// compare-and-swap that stops an orphaned background run from racing a newer
// one (no row matched = the run is orphaned and stops).
//
// SPLIT (MESITA-7030): the row shape and patch keys are reservation-shape.ts,
// validateReservationPatch is reservation-validate.ts, and the reads of the
// two leg tables (withLegs, callsOfKind, failedCalls, …) are
// reservation-legs-read.ts. Every read and write of the reservations table
// stays here.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  fromPlaceIdRow,
  remapPlaceIdIdent,
  remapPlaceIdSelect,
  toPlaceIdPatch,
} from "../places/place-id.ts";
import { publishToPlace, publishToUser } from "../core/realtime.ts";
import { runInBackground } from "../core/background.ts";
import {
  CALL_FIELDS,
  type CallKind,
  type CallRow,
  type FlatGuard,
  matchGuards,
  MOVED_FIELDS,
  splitGuards,
  type SplitPatch,
  splitPatch,
  type SqlGuard,
  ticketSelect,
} from "./reservation-split.ts";
import type { ReservationPatch } from "./reservation-shape.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { callsOfKind, withLegs } from "./reservation-legs-read.ts";

export { type FlatGuard, ticketSelect } from "./reservation-split.ts";

// ── Reading a ticket (MESITA-5451) ──────────────────────────────────────────

/** One ticket by id with flat columns, or null. */
export async function readTicket<T = Record<string, unknown>>(
  admin: SupabaseClient,
  id: string,
  select: string,
): Promise<{ row: T | null; error: string | null }> {
  const { data, error } = await admin
    .from("reservations")
    .select(ticketSelect(select))
    .eq("id", id)
    .maybeSingle();
  if (error) return { row: null, error: error.message };
  if (!data) return { row: null, error: null };
  try {
    const [row] = await withLegs<T>(admin, [data as unknown as T], select);
    return { row: row ?? null, error: null };
  } catch (e) {
    return { row: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Call statuses that mean a leg is owed, parked or on the line. */
const LIVE_CALL_STATUSES = ["scheduled", "pending", "running", "ringing", "calling"];

/**
 * Whether the minute cron has anything to do (MESITA-5451): a call owed,
 * parked or on the line, a reservation still pending (booking, or an open
 * counter-offer), or an open change proposal. Every sweep step acts only on
 * one of these, so with none the cron stops after these three reads.
 */
export async function hasLiveWork(admin: SupabaseClient): Promise<boolean> {
  const [calls, pending, changes] = await Promise.all([
    admin.from("reservation_calls").select("reservation_id").in("status", LIVE_CALL_STATUSES).limit(1),
    admin.from("reservations").select("id").eq("status", "pending").limit(1),
    admin.from("reservation_changes").select("id").eq("status", "proposed").limit(1),
  ]);
  for (const r of [calls, pending, changes]) {
    if (r.error) throw new Error(`live-work read failed: ${r.error.message}`);
  }
  return (calls.data ?? []).length + (pending.data ?? []).length + (changes.data ?? []).length > 0;
}

/** Open change proposals past their deadline: their tickets' ids. */
async function expiredChangeIds(admin: SupabaseClient, nowIso: string): Promise<string[]> {
  const { data, error } = await admin
    .from("reservation_changes")
    .select("reservation_id")
    .eq("status", "proposed")
    .lte("expires_at", nowIso);
  if (error) throw new Error(`reservation_changes read failed: ${error.message}`);
  return [...new Set((data ?? []).map((r) => String((r as { reservation_id: string }).reservation_id)))];
}

// ── writeReservation — THE write door (single-row) ─────────────────────────

export type ReservationWriteResult =
  | { ok: true; row: Record<string, unknown> | null }
  | { ok: false; error: string; code?: string };

type ReservationWriteArgs =
  | { mode: "insert"; patch: ReservationPatch; select?: string }
  | {
    mode: "update";
    id: string;
    patch: ReservationPatch;
    /** Extra equality guards beyond `id` — e.g. {consumer_id}, {run_id},
     * {state: "pending"}, {callback_state: "ringing"}: any flat field, on
     * whichever table holds it. Checked and written as one compare-and-swap. */
    match?: Record<string, string>;
    /** Guards equality cannot say (in, neq, lt, …), on flat fields. */
    guards?: FlatGuard[];
    select?: string;
  };

// ── Telling the guest's screens (MESITA-5800) ───────────────────────────────
//
// Bookings follows a reservation live: Pending, then Calling while the
// booking call is on the line, then Pending again or its final status. Every
// write that can move what the guest's list shows passes applyWrite below,
// so this is the one call site: once such a write has landed, the guest's
// Realtime topic hears `{ kind: "reservation", id }` (publishToUser,
// _shared/core/realtime.ts) and the screens re-read consumer-reservations-list.
// The event is a nudge: never a name, a phone or a time, and the status
// itself stays the server's answer on the re-read. The `realtime` flag off,
// nothing is sent. MESITA-5892: the same write tells the reservation's place
// (place:<id>, publishToPlace) the same nudge, so the Business Console's open
// pages see a new reservation and a status change without a reload.
//
// The nudge runs past the write's answer (tellGuestSoon, MESITA-5890): its
// guest read, flag read and broadcast (up to 2 s) never hold up the caller,
// an agent's tool call or a cron sweep's next ticket. The edge runtime keeps
// the isolate alive for it (runInBackground).

/** The flat fields whose change can move what the guest's Bookings and the
 *  reservation page show: the stored status, the booking call starting or
 *  ending (Calling is attempts_state 'running', tickets/catalog.ts), the
 *  table's time, the place's offer, a change the place asked for. Claims,
 *  call logs, counters and notes are not here: the guest sees none of them. */
const GUEST_SHOWN_FIELDS: ReadonlySet<string> = new Set([
  "state",
  "attempts_state",
  "reserved_at",
  "alternatives",
  "change_state",
]);

/** Whether a flat patch can move what the guest's screens show. */
export function touchesGuestView(patch: Record<string, unknown>): boolean {
  return Object.keys(patch).some((k) => GUEST_SHOWN_FIELDS.has(k));
}

/**
 * Tell the reservation's guest, and its place (MESITA-5892), that it
 * changed. One read of the ticket's guest and place, then publishToUser and
 * publishToPlace, the same `{ kind: "reservation", id }` to each: the
 * guest's Bookings and the Business Console's open pages re-read. Never
 * throws and never fails the write that caused it: a lost nudge leaves the
 * screen on its next read. Answers who was told.
 */
export async function tellGuest(admin: SupabaseClient, id: string): Promise<{ guest: boolean; place: boolean }> {
  try {
    const { data, error } = await admin
      .from("reservations")
      .select("consumer_id, place_id")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      console.error(`[reservation-doc] guest of ${id} not read: ${error.message}`);
      return { guest: false, place: false };
    }
    const row = (data ?? null) as { consumer_id?: unknown; place_id?: unknown } | null;
    const event = { kind: "reservation", id };
    const guest = typeof row?.consumer_id === "string" ? await publishToUser(admin, row.consumer_id, event) : false;
    const place = typeof row?.place_id === "string" ? await publishToPlace(admin, row.place_id, event) : false;
    return { guest, place };
  } catch (e) {
    console.error(`[reservation-doc] guest of ${id} not told:`, e instanceof Error ? e.message : e);
    return { guest: false, place: false };
  }
}

/** Nudges still on their way; tests wait for them (guestTellsSettled). */
const pendingTells = new Set<Promise<unknown>>();

/**
 * Tell the guest's screens past the caller's answer. With `consumerId` (a
 * writer that already knows the guest) the guest is not read again.
 */
export function tellGuestSoon(
  admin: SupabaseClient,
  id: string,
  consumerId?: string,
): void {
  const task: Promise<unknown> = (consumerId
    ? publishToUser(admin, consumerId, { kind: "reservation", id })
    : tellGuest(admin, id)).finally(() => pendingTells.delete(task));
  pendingTells.add(task);
  runInBackground(task);
}

/** Resolves once every nudge sent so far has finished (tests). */
export async function guestTellsSettled(): Promise<void> {
  while (pendingTells.size > 0) await Promise.allSettled([...pendingTells]);
}

/** The SQL write: one ticket across its three tables, every guard checked
 *  under the ticket's row lock (reservation_write). False = a guard failed
 *  or the ticket is gone. A landed write that can move what the guest sees
 *  tells the guest's screens (tellGuestSoon), after the commit, so their
 *  re-read sees it, and past the answer, so the write waits on no nudge. */
async function applyWrite(
  admin: SupabaseClient,
  id: string,
  patch: Record<string, unknown>,
  guards: FlatGuard[],
): Promise<{ ok: true; applied: boolean } | { ok: false; error: string; code?: string }> {
  const res = await applySqlWrite(admin, id, patch, guards);
  if (res.ok && res.applied && touchesGuestView(patch)) tellGuestSoon(admin, id);
  return res;
}

async function applySqlWrite(
  admin: SupabaseClient,
  id: string,
  patch: Record<string, unknown>,
  guards: FlatGuard[],
): Promise<{ ok: true; applied: boolean } | { ok: false; error: string; code?: string }> {
  let parts: SplitPatch;
  let sqlGuards: SqlGuard[];
  try {
    parts = splitPatch(patch);
    sqlGuards = splitGuards(guards, remapPlaceIdIdent);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const { data, error } = await admin.rpc("reservation_write", {
    p_id: id,
    p_row: toPlaceIdPatch(parts.row),
    p_calls: parts.calls,
    p_change: parts.change,
    p_guards: sqlGuards,
  });
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, applied: data === true };
}

/**
 * THE reservation write door for single-row inserts/updates. Every insert or
 * by-id update of a reservation goes through this — it is the only place a
 * patch is checked against the aggregate's shape and closed key sets before
 * Postgres ever sees it. The flat patch is split across reservations,
 * reservation_calls and reservation_changes (MESITA-5451). `select`, when
 * given, re-reads exactly those flat columns after the write; omitted, the
 * write is fire-and-check-error. An update whose guards fail changes nothing:
 * with `select` it answers ok:false code PGRST116 (no row), as PostgREST's
 * filtered update did; without, ok with row null.
 */
export async function writeReservation(
  admin: SupabaseClient,
  args: ReservationWriteArgs,
): Promise<ReservationWriteResult> {
  const validated = validateReservationPatch(args.patch);
  if (!validated.ok) return { ok: false, error: validated.error };
  const patch = validated.patch as Record<string, unknown>;

  if (args.mode === "insert") {
    let parts: SplitPatch;
    try {
      parts = splitPatch(patch);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    const { data, error } = await admin
      .from("reservations")
      .insert(toPlaceIdPatch(parts.row))
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message, code: error.code };
    const id = String((data as { id: string }).id);
    // The insert trigger made the four call rows; legs the patch set go on them.
    if (Object.keys(parts.calls).length > 0 || parts.change) {
      const legs = Object.fromEntries(
        Object.entries(patch).filter(([k]) => MOVED_FIELDS.has(k)),
      );
      const res = await applySqlWrite(admin, id, legs, []);
      if (!res.ok) return res;
    }
    // A new ticket is new on the guest's Bookings: told once, legs and all.
    tellGuestSoon(admin, id);
    return await reread(admin, id, args.select);
  }

  const res = await applyWrite(admin, args.id, patch, [...matchGuards(args.match), ...(args.guards ?? [])]);
  if (!res.ok) return res;
  if (!res.applied) {
    return args.select ? { ok: false, error: "no reservation matched the write's guards", code: "PGRST116" } : { ok: true, row: null };
  }
  return await reread(admin, args.id, args.select);
}

async function reread(admin: SupabaseClient, id: string, select?: string): Promise<ReservationWriteResult> {
  if (!select) return { ok: true, row: null };
  const got = await readTicket(admin, id, remapPlaceIdSelect(select));
  if (got.error) return { ok: false, error: got.error };
  if (!got.row) return { ok: false, error: "reservation not found after write", code: "PGRST116" };
  return { ok: true, row: fromPlaceIdRow(got.row as Record<string, unknown>) };
}

// ── Multi-row and compare-and-swap writes (MESITA-5448, MESITA-5451) ────────
//
// The statements the retry cron and the call engine need beyond one guarded
// write: sweeps over many tickets. Each finds its candidates, then writes
// each one through reservation_write with the sweep's conditions as guards,
// so a ticket that moved on between the read and the write is left alone.
// Each takes a patch its caller ALREADY ran through validateReservationPatch.
// They answer `{ data: [{ id, … }] }` for the tickets actually written.

type SweepRow = { id: string } & Record<string, unknown>;

async function sweepWrite(
  admin: SupabaseClient,
  rows: SweepRow[],
  patch: Record<string, unknown>,
  guards: FlatGuard[],
): Promise<{ data: SweepRow[]; error: string | null }> {
  const done: SweepRow[] = [];
  let firstError: string | null = null;
  for (const r of rows) {
    const res = await applyWrite(admin, r.id, patch, guards);
    if (!res.ok) {
      firstError ??= res.error;
      console.error(`[reservation-doc] sweep write ${r.id}: ${res.error}`);
    } else if (res.applied) done.push(r);
  }
  return { data: done, error: firstError };
}

/** Ticket ids among `ids` matching the ticket-table filter `where`. */
async function ticketsAmong(
  admin: SupabaseClient,
  ids: string[],
  select: string,
  // deno-lint-ignore no-explicit-any
  where: (q: any) => any,
): Promise<SweepRow[]> {
  if (ids.length === 0) return [];
  const unique = [...new Set(ids)];
  const out: SweepRow[] = [];
  // One `.in()` per 100 ids keeps the URL short, as withLegs does.
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await where(
      admin.from("reservations").select(select).in("id", unique.slice(i, i + 100)),
    );
    if (error) throw new Error(`reservations read failed: ${error.message}`);
    out.push(...((data ?? []) as SweepRow[]));
  }
  return out;
}

/** Ids of the tickets whose `kind` call is in `statuses` (and, when given,
 *  has / lacks a conversation id). */
async function callTicketIds(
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

/** Cron 0b: confirmed tables whose change nobody answered and that owe no
 *  notice yet → `patch` (keep the original, change_declined notice owed). */
export async function expireUnansweredChanges(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  nowIso: string,
) {
  const rows = (await expiredChangeIds(admin, nowIso)).map((id) => ({ id }));
  return await sweepWrite(admin, rows, patch, [
    { field: "change_state", op: "eq", v: "proposed" },
    { field: "change_expires_at", op: "lte", v: nowIso },
    { field: "state", op: "eq", v: "confirmed" },
    { field: "notice_state", op: "not_in", v: ["pending", "scheduled", "running"] },
  ]);
}

/** Cron 0b: every other open change proposal past its deadline → `patch`. */
export async function closeUnansweredChanges(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  nowIso: string,
) {
  const rows = (await expiredChangeIds(admin, nowIso)).map((id) => ({ id }));
  return await sweepWrite(admin, rows, patch, [
    { field: "change_state", op: "eq", v: "proposed" },
    { field: "change_expires_at", op: "lte", v: nowIso },
  ]);
}

/**
 * Cron 1: pending tickets past the expiry floor → `patch`. A ticket whose
 * attempt still reads 'running' is taken too (MESITA-5564): nothing rings at
 * or after the table's time and a call is given up 30 min after its claim,
 * so a run still 'running' hours past the table is a dead one, and this
 * backstop is the last way out of pending.
 */
export async function expireStalePending(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  const { data, error } = await admin
    .from("reservations")
    .select("id, consumer_id, reference_code, place_id, reserved_at, attempts_state, reported_verdict")
    .eq("status", "pending")
    .lt("reserved_at", expiryFloor);
  if (error) return { data: [] as SweepRow[], error: error.message };
  // An open counter-offer waits until its own deadline, which may be a later
  // day than the requested slot; the sweep's step 0 releases it then
  // (offerDeadline, MESITA-6194). Past the longest wait it is buried here.
  const offerFloor = new Date(new Date(expiryFloor).getTime() - 31 * 86_400_000).toISOString();
  const rows = ((data ?? []) as Array<SweepRow & Record<string, unknown>>).filter((r) =>
    !(r.attempts_state === "answered" && r.reported_verdict === "counter_offer" &&
      typeof r.reserved_at === "string" && r.reserved_at >= offerFloor)
  );
  return await sweepWrite(admin, rows as SweepRow[], patch, [
    { field: "state", op: "eq", v: "pending" },
    { field: "reserved_at", op: "lt", v: expiryFloor },
  ]);
}

/** A waiting ticket as the expiry line reads it (reservation-retry.ts). */
type WaitingTicket = SweepRow & {
  consumer_id: string;
  reference_code: string | null;
  place_id: string | null;
  state: string;
  reserved_at: string;
  modification_of: string | null;
  attempts_state: string;
  call_attempts: number;
  next_attempt_at: string | null;
};

const WAITING_COLUMNS =
  "id, consumer_id, reference_code, place_id, state, reserved_at, modification_of, attempts_state, call_attempts, next_attempt_at";
/** A ticket still waiting on a retry, both immediate tries rung. */
const WAITING_GUARDS: FlatGuard[] = [
  { field: "state", op: "eq", v: "pending" },
  { field: "attempts_state", op: "eq", v: "scheduled" },
  { field: "call_attempts", op: "not_in", v: [0, 1] },
];

/**
 * Cron 1: pending tickets parked for a retry whose table is before `line`
 * (now + the expire-before lead) and that `past` admits (pastExpiryLine: both
 * immediate tries rang) → `patch`. A ticket that was moving a table the
 * place still holds also gets `release`, so the place is told to free it.
 * The guards repeat the rule under the row lock: a ticket whose call started,
 * or that the guest moved, between the read and the write is left alone.
 */
export async function expireUnconfirmed(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  release: Record<string, unknown>,
  line: string,
  past: (t: WaitingTicket) => boolean,
) {
  const ids = await callTicketIds(admin, "attempt", ["scheduled"]);
  const waiting = await readTicketsAmong<WaitingTicket>(
    admin,
    ids,
    WAITING_COLUMNS,
    (q) => q.eq("status", "pending").lt("reserved_at", line),
  );
  const due = waiting.filter(past);
  const guards: FlatGuard[] = [...WAITING_GUARDS, { field: "reserved_at", op: "lt", v: line }];
  const plain = await sweepWrite(admin, due.filter((t) => !t.modification_of), patch, guards);
  const moved = await sweepWrite(
    admin,
    due.filter((t) => !!t.modification_of),
    { ...patch, ...release },
    guards,
  );
  return { data: [...plain.data, ...moved.data] as WaitingTicket[], error: plain.error ?? moved.error };
}

/**
 * Cron 1: pending tickets parked on a try that `late` says can no longer ring
 * in time (parkedOutOfTime: the try falls past the expiry line) → `patch`,
 * now and not when the line comes (MESITA-5640). `release` as above. The
 * guards repeat the rule under the row lock: a ticket whose call started,
 * whose table the guest moved later, or whose try was parked again, between
 * the read and the write is left alone.
 */
export async function expireParkedOutOfTime(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  release: Record<string, unknown>,
  late: (t: WaitingTicket) => boolean,
) {
  const ids = await callTicketIds(admin, "attempt", ["scheduled"]);
  const waiting = await readTicketsAmong<WaitingTicket>(
    admin,
    ids,
    WAITING_COLUMNS,
    (q) => q.eq("status", "pending"),
  );
  const data: WaitingTicket[] = [];
  let error: string | null = null;
  for (const t of waiting.filter(late)) {
    const res = await sweepWrite(admin, [t], t.modification_of ? { ...patch, ...release } : patch, [
      ...WAITING_GUARDS,
      { field: "reserved_at", op: "lte", v: t.reserved_at },
      // The try `late` judged, and no other: a ticket re-parked since the read
      // is judged again by the next sweep, not ended on this reading
      // (MESITA-5851).
      { field: "next_attempt_at", op: "at", v: t.next_attempt_at },
    ]);
    data.push(...(res.data as WaitingTicket[]));
    error ??= res.error;
  }
  return { data, error };
}

/** Cron 2: owed notices whose slot passed the expiry floor → `patch`. */
export async function skipMootNotices(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  const states = ["pending", "scheduled"];
  const ids = await callTicketIds(admin, "notice", states);
  const rows = await ticketsAmong(admin, ids, "id", (q) => q.lt("reserved_at", expiryFloor));
  return await sweepWrite(admin, rows, patch, [
    { field: "notice_state", op: "in", v: states },
    { field: "reserved_at", op: "lt", v: expiryFloor },
  ]);
}

/** Cron 2: reminders whose slot passed the expiry floor → `patch`. */
export async function skipMootReminders(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  const states = ["scheduled", "idle"];
  const ids = await callTicketIds(admin, "reminder", states);
  const rows = await ticketsAmong(admin, ids, "id", (q) => q.lt("reserved_at", expiryFloor));
  return await sweepWrite(admin, rows, patch, [
    { field: "reminder_state", op: "in", v: states },
    { field: "reserved_at", op: "lt", v: expiryFloor },
  ]);
}

/** Cron 3: claims whose call was never placed (`convNull` still null, when
 *  given) and that are stale since `staleClaim`, or carry no claim time at
 *  all (MESITA-5564: a leg in flight with no clock has no other way out)
 *  → `patch`. `field` and `convNull` are flat names of one leg's status and
 *  conversation id. */
export async function reapUnplacedClaims(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  rule: { field: string; states: string[]; convNull: string | null },
  staleClaim: string,
) {
  const leg = CALL_FIELDS[rule.field];
  if (!leg) throw new Error(`reapUnplacedClaims: ${rule.field} is not a call status`);
  const ids = await callTicketIds(admin, leg[0], rule.states, rule.convNull ? "null" : undefined);
  const rows = await ticketsAmong(
    admin,
    ids,
    "id, claimed_at",
    (q) => q.or(`claimed_at.is.null,claimed_at.lt.${staleClaim}`),
  );
  const unplaced: FlatGuard[] = [{ field: rule.field, op: "in", v: rule.states }];
  if (rule.convNull) unplaced.push({ field: rule.convNull, op: "is_null" });
  // The same condition again under the row lock, one shape per kind of row.
  const stale = await sweepWrite(admin, rows.filter((r) => r.claimed_at != null), patch, [
    ...unplaced,
    { field: "claimed_at", op: "not_null" },
    { field: "claimed_at", op: "lt", v: staleClaim },
  ]);
  const clockless = await sweepWrite(admin, rows.filter((r) => r.claimed_at == null), patch, [
    ...unplaced,
    { field: "claimed_at", op: "is_null" },
  ]);
  return { data: [...stale.data, ...clockless.data], error: stale.error ?? clockless.error };
}

/**
 * Cron 3c (MESITA-5564): a ticket that still carries a claim time while none
 * of its four calls is being dialed or is on the line → claimed_at null. The
 * outcome door releases the claim itself; this takes the ones a run left
 * behind without passing it (a dead end, a parked retry) and the tickets that
 * finished before the door did.
 *
 * One statement (reservation_release_idle_claims, MESITA-5851): at most
 * `limit` tickets per sweep, oldest claim first. Each is locked and checked
 * again before it is written, so a claim made since the read is left alone,
 * and a release leaves updated_at as it was: nothing the guest sees changed.
 * `inFlight` is each leg's status field and its in-flight states
 * (IN_FLIGHT in call-outcome-legs.ts).
 */
export async function releaseIdleClaims(
  admin: SupabaseClient,
  inFlight: ReadonlyArray<{ field: string; states: readonly string[] }>,
  limit: number,
): Promise<{ data: SweepRow[]; error: string | null }> {
  const byKind: Record<string, string[]> = {};
  for (const f of inFlight) {
    const leg = CALL_FIELDS[f.field];
    if (!leg) throw new Error(`releaseIdleClaims: ${f.field} is not a call status`);
    (byKind[leg[0]] ??= []).push(...f.states);
  }
  const { data, error } = await admin.rpc("reservation_release_idle_claims", {
    p_limit: limit,
    p_in_flight: byKind,
  });
  if (error) return { data: [], error: error.message };
  return { data: ((data ?? []) as unknown[]).map((id) => ({ id: String(id) })), error: null };
}

/** Call engine: claim a ticket's owed notice, compare-and-swap on notice_state. */
export async function claimNoticeLeg(
  admin: SupabaseClient,
  reservationId: string,
  patch: Record<string, unknown>,
  /** More conditions the claim must meet, e.g. no other leg in flight. */
  extra: FlatGuard[] = [],
) {
  return await sweepWrite(admin, [{ id: reservationId }], patch, [
    { field: "notice_state", op: "in", v: ["pending", "scheduled"] },
    ...extra,
  ]);
}

/** Call engine: claim a pending ticket's booking leg unless one is running. */
export async function claimBookingLeg(
  admin: SupabaseClient,
  reservationId: string,
  patch: Record<string, unknown>,
) {
  return await sweepWrite(admin, [{ id: reservationId }], patch, [
    { field: "state", op: "eq", v: "pending" },
    { field: "attempts_state", op: "neq", v: "running" },
  ]);
}

/** Tickets among `ids` (any order) matching the ticket-table filter, with
 *  the caller's flat columns. For the cron's due lists. */
export async function readTicketsAmong<T>(
  admin: SupabaseClient,
  ids: string[],
  select: string,
  // deno-lint-ignore no-explicit-any
  where: (q: any) => any = (q) => q,
): Promise<T[]> {
  const rows = await ticketsAmong(admin, ids, ticketSelect(select), where);
  return await withLegs<T>(admin, rows as unknown as T[], select);
}
