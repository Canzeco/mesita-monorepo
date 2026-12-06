// STORAGE (MESITA-5451): the flat ReservationDoc below is one ticket across
// three tables — reservations (was reservation_tickets), reservation_calls (attempt · callback ·
// notice · reminder) and reservation_changes. The map is reservation-split.ts;
// writes go through SQL reservation_write (one guarded transaction), reads
// through readTicket / withLegs. The history below predates the split.
//
// The reservation aggregate — validator + THE write door (MESITA-1280, child
// of MESITA-1247 "Mesita as documents" §C, aggregate 2 of 6 to route). Table:
// public.reservation_tickets — read/written by the LIVE Reservationist agent
// fleet (a1-a4, ElevenLabs-backed) mid-call, not just by form submits.
//
// WRITE-SURFACE RESEARCH (grep `.from("reservations")` for
// insert/update/upsert/delete across supabase/supabase/functions/, 2026-08-23):
// no `.delete(`/`.upsert(` anywhere — every write is insert or update. 28
// write call sites across 10 files:
//   _shared/reservations/agent-tools.ts (cancelTicket, 1 site — 4 callers share it),
//   agent-booker-outcome-report (1), agent-confirmer-reservation-confirm (4),
//   consumer-reservation-create (1 insert), consumer-mcp/index.ts
//   (1 insert; retired in MESITA-2090), consumer-reservation-update (1),
//   consumer-reservation-confirm (2) — 11 sites routed through
//   writeReservation below; business-web-confirm-reservation (1; retired in
//   MESITA-2090), cron-reservations-retry
//   (3, all bulk/filtered `.in()`/`.lt()` sweeps) — 4 more sites gated
//   through validateReservationPatch directly (see below for why they don't
//   use writeReservation); and internal-reservation-call-place (13 — the
//   live call engine: guardedRecord plus 12 direct writes, routed in a
//   follow-up PR, MESITA-1280, once this file's write-surface research
//   confirmed every literal value it writes was already covered by the
//   closed sets below). All 28 of 28 routed.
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
//     contract, the same move consumer-doc.ts made for `code`.
//   - reported_verdict, if set, is one of the 6 values eleven-a1-report-
//     outcome's own VERDICTS list accepts (confirmed/counter_offer/declined/
//     unreachable/wrong_number/machine) — not a DB CHECK (plain text column), but the
//     one EF that ever writes it already enforces exactly this set; the
//     validator mirrors that EF's law rather than leaving the column wide
//     open to every other writer.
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
// `reported_verdict`/`alternatives`/`outcome_note` in one invariant. Per this
// issue's own landmine note, those three are written mid-call by
// agent-booker-outcome-report WITHOUT flipping state (state transitions are
// owned by internal-reservation-call-place) — but OTHER legitimate patches
// (agent-confirmer-reservation-confirm, consumer-reservation-update's
// reschedule reset, and business-web-confirm-reservation until MESITA-2090
// retired it) DO set state and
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
// internal-reservation-call-place/index.ts (the live Reservationist call
// engine, 12+ raw/guarded update sites) is NOT routed through this door by
// this PR. Its writes run through `guardedRecord`, a run_id compare-and-swap
// guard that stops an orphaned background run from racing a newer one — a
// concurrency contract this door does not (yet) model, plus a handful of
// catch-block fallback writes with their own semantics. Rerouting it needs
// its own dedicated, carefully-verified pass, not a blind sweep appended
// here; see the MESITA-1280 Linear comment for the explicit list of what
// remains.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  fromPlaceIdRow,
  remapPlaceIdIdent,
  remapPlaceIdSelect,
  toPlaceIdPatch,
} from "../places/place-id.ts";
import { isNullableString } from "../core/doc-schema.ts";
import { publishToPlace, publishToUser } from "../core/realtime.ts";
import { runInBackground } from "../core/background.ts";
import {
  CALL_COLUMNS,
  CALL_FIELDS,
  type CallKind,
  type CallRow,
  CHANGE_COLUMNS,
  CHANGE_FIELDS,
  type ChangeRow,
  type FlatGuard,
  flattenLegs,
  matchGuards,
  MOVED_FIELDS,
  movedIn,
  NOTE_FIELD,
  splitGuards,
  type SplitPatch,
  splitPatch,
  type SqlGuard,
  ticketSelect,
} from "./reservation-split.ts";

export { type FlatGuard, ticketSelect } from "./reservation-split.ts";

// ── ReservationDoc — the full row shape ─────────────────────────────────────

export type ReservationState =
  | "pending"
  | "confirmed"
  | "declined"
  | "cancelled"
  | "unreachable"
  | "unresolved";

export type ReportedVerdict =
  | "confirmed"
  | "counter_offer"
  | "declined"
  | "unreachable"
  | "wrong_number"
  | "machine";

export type AttemptsState =
  | "idle"
  | "running"
  | "scheduled"
  | "answered"
  | "error"
  | "exhausted"
  | "cancelled";

export type CallbackState =
  | "none"
  | "scheduled"
  | "ringing"
  | "calling"
  | "answered"
  | "failed"
  | "skipped";

export type NoticeState =
  | "none"
  | "pending"
  | "scheduled"
  | "running"
  | "done"
  | "failed"
  | "skipped";

/** place_cancel: a1 releases the place's table · guest_cancel: a2 tells the
 *  guest the place cancelled · change_declined: a1 tells the place the guest
 *  kept the original table (MESITA-4073) · offer_taken: a1 tells the place
 *  which of its offered times the guest took, and that the others are free
 *  (MESITA-5918). */
export type NoticeKind = "place_cancel" | "guest_cancel" | "change_declined" | "offer_taken";

/** Every notice kind, in the order the sweep wakes them (retry-sweep.ts). */
export const NOTICE_KINDS: readonly NoticeKind[] = ["place_cancel", "guest_cancel", "change_declined", "offer_taken"];

/**
 * A cancel or release notice owed now (legs 5/6): pending, no rung spent, and
 * a full outage budget (MESITA-5945). outage_retries is the ticket's one
 * platform-outage count; whatever spent it (the booking run, the kept-table
 * call) is over once a cancel or a release is owed, and a notice that
 * inherited a spent budget went straight to failed on its first platform
 * failure, so the side that did not cancel was never told.
 */
export function owedNotice(kind: "place_cancel" | "guest_cancel") {
  return {
    notice_kind: kind,
    notice_state: "pending",
    notice_attempts: 0,
    notice_next_at: null,
    outage_retries: 0,
  } as const;
}

/** A change the place asked for on a3's line (MESITA-4073). */
export type ChangeState = "none" | "proposed" | "accepted" | "declined" | "expired";

export type ReminderState =
  | "idle"
  | "scheduled"
  | "ringing"
  | "calling"
  | "answered"
  | "failed"
  | "skipped";

export type CancelledBy = "consumer" | "business" | "agent";

export type ConsumerNotify = "call" | "app";

/** One option the place volunteered — mirrors reservation-alternatives.ts's PlaceAlternative. */
export type ReservationAlternative = {
  time: string;
  date?: string;
  note?: string;
};

/** One call of one leg (booking, guest call, notice or reminder): a row of
 *  that leg's log (MESITA-5562). The engine opens it when it dials; the
 *  outcome door closes it with the last four fields (call-log.ts). */
export type ReservationAttempt = {
  n: number;
  started_at: string;
  conversation_id: string | null;
  /** A short code: dialing, ringing, confirmed, no_answer, answered, … */
  result: string;
  /** When the call ended, or when Mesita stopped waiting for its result. */
  ended_at?: string | null;
  /** Seconds on the line, as ElevenLabs reports them; null when unknown. */
  duration_secs?: number | null;
  /** What this call earned, in one line: the ticket's note at that moment. */
  outcome?: string | null;
  /** The agent's summary of the conversation, from ElevenLabs. */
  summary?: string | null;
  /** A booking row from before the guest's last reschedule (call-log.ts). */
  earlier_round?: boolean;
};

export type ReservationDoc = {
  id: string;
  created_at: string;
  updated_at: string;
  consumer_id: string;
  project_id: string;
  reserved_at: string;
  party_size: number;
  state: ReservationState;
  notes: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  call_attempts: number;
  last_conversation_id: string | null;
  last_called_at: string | null;
  last_call_state: string | null;
  reference_code: string | null;
  is_test: boolean;
  place_phone: string | null;
  consumer_phone: string | null;
  attempts: ReservationAttempt[];
  /** The guest call's, the notice's and the reminder's own logs (MESITA-5562). */
  callback_log: ReservationAttempt[];
  notice_log: ReservationAttempt[];
  reminder_log: ReservationAttempt[];
  attempts_planned: number;
  attempts_state: AttemptsState;
  callback_state: CallbackState;
  callback_conversation_id: string | null;
  callback_at: string | null;
  reported_verdict: ReportedVerdict | null;
  alternatives: ReservationAlternative[];
  outcome_note: string | null;
  consumer_confirmed_at: string | null;
  cancelled_by: CancelledBy | null;
  negotiation_rounds: number;
  next_attempt_at: string | null;
  callback_attempts: number;
  callback_next_attempt_at: string | null;
  notice_kind: NoticeKind | null;
  notice_state: NoticeState;
  notice_attempts: number;
  notice_next_at: string | null;
  notice_conversation_id: string | null;
  run_id: string | null;
  claimed_at: string | null;
  outage_retries: number;
  reschedules_today: number;
  reschedules_day: string | null;
  modification_of: string | null;
  consumer_notify: ConsumerNotify;
  /** How a CONFIRMED table reaches the guest (MESITA-4187): "app" only, or
   *  "call" — a2 also phones. consumer_notify covers other times/refusals. */
  confirm_notify: ConsumerNotify;
  reminder_state: ReminderState;
  reminder_at: string | null;
  reminder_attempts: number;
  reminder_conversation_id: string | null;
  /** The name the table is booked under (MESITA-3607); null on older tickets,
   *  which use the consumer's profile name. */
  guest_first_name: string | null;
  guest_last_name: string | null;
  /** The Reserve request that made this ticket (MESITA-3619); a retried
   *  create with the same id returns this ticket. Null on older tickets. */
  request_id: string | null;
  /** How far from reserved_at a1 may take a time without asking (MESITA-3957):
   *  0 exact · 30 · 60 minutes either side. */
  time_window_minutes: TimeWindowMinutes;
  /** Where the guest wants to sit (MESITA-3957). */
  seating: Seating;
  /** The time a1 got inside the window, reported mid-call; the confirmed
   *  outcome moves reserved_at to it. Null = the asked time. */
  reported_time: string | null;
  /** What the place set and a1 accepted for the guest: a table time limit, a
   *  tolerance rule (MESITA-3957). Shown to the guest. */
  confirmed_terms: string | null;
  /** A place's proposed change of time and/or party size (MESITA-4073):
   *  the table keeps its own until the guest accepts in the app. */
  change_state: ChangeState;
  change_reserved_at: string | null;
  change_party_size: number | null;
  change_note: string | null;
  change_proposed_at: string | null;
  change_expires_at: string | null;
  change_answered_at: string | null;
};

export const TIME_WINDOW_VALUES = [0, 30, 60] as const;
export type TimeWindowMinutes = typeof TIME_WINDOW_VALUES[number];
/** decision: 30 minutes either side (MESITA-3957, Pato's call). */
export const DEFAULT_TIME_WINDOW: TimeWindowMinutes = 30;
export const SEATING_VALUES = ["any", "inside", "outside", "bar"] as const;
export type Seating = typeof SEATING_VALUES[number];

// Every field a patch may touch — everything except `id` (server-generated,
// gen_random_uuid() default) and `created_at` (server-stamped, never
// patched). `updated_at` stays IN the set: a `reservations_set_updated_at`
// trigger owns it on every UPDATE regardless, but business-web-confirm-
// reservation already sets it explicitly in its patch today — excluding it
// would be a behavior change this refactor isn't here to make.
export const RESERVATION_PATCH_KEYS = [
  "updated_at",
  "consumer_id",
  "project_id",
  "reserved_at",
  "party_size",
  "state",
  "notes",
  "confirmed_at",
  "cancelled_at",
  "call_attempts",
  "last_conversation_id",
  "last_called_at",
  "last_call_state",
  "reference_code",
  "is_test",
  "place_phone",
  "consumer_phone",
  "attempts",
  "callback_log",
  "notice_log",
  "reminder_log",
  "attempts_planned",
  "attempts_state",
  "callback_state",
  "callback_conversation_id",
  "callback_at",
  "reported_verdict",
  "alternatives",
  "outcome_note",
  "consumer_confirmed_at",
  "cancelled_by",
  "negotiation_rounds",
  "next_attempt_at",
  "callback_attempts",
  "callback_next_attempt_at",
  "notice_kind",
  "notice_state",
  "notice_attempts",
  "notice_next_at",
  "notice_conversation_id",
  "run_id",
  "claimed_at",
  "outage_retries",
  "reschedules_today",
  "reschedules_day",
  "modification_of",
  "consumer_notify",
  "confirm_notify",
  "reminder_state",
  "reminder_at",
  "reminder_attempts",
  "reminder_conversation_id",
  "guest_first_name",
  "guest_last_name",
  "request_id",
  "time_window_minutes",
  "seating",
  "reported_time",
  "confirmed_terms",
  "change_state",
  "change_reserved_at",
  "change_party_size",
  "change_note",
  "change_proposed_at",
  "change_expires_at",
  "change_answered_at",
] as const satisfies readonly (keyof Omit<ReservationDoc, "id" | "created_at">)[];

// Compile-time exhaustiveness check the other direction — same discipline
// consumer-doc.ts borrows from FUNCTION_STATE_KEYS/CRENUP_STEP_META
// (MESITA-1222): a field added to ReservationDoc and forgotten here fails
// the build instead of silently becoming unwritable.
type _MissingFromPatchKeys = Exclude<
  keyof Omit<ReservationDoc, "id" | "created_at">,
  typeof RESERVATION_PATCH_KEYS[number]
>;
const _assertNoMissingPatchKeys: _MissingFromPatchKeys extends never ? true
  : ["RESERVATION_PATCH_KEYS is missing a field from ReservationDoc", _MissingFromPatchKeys] = true;
void _assertNoMissingPatchKeys;

export type ReservationPatch = Partial<
  Pick<ReservationDoc, typeof RESERVATION_PATCH_KEYS[number]>
>;

// ── validateReservationPatch — belt 2 ──────────────────────────────────────

export type ReservationValidationResult =
  | { ok: true; patch: ReservationPatch }
  | { ok: false; error: string };

/** How long a slot counts as upcoming after its time — you're still at the
 *  table. Past it, a reservation is "passed": it lists under History and can
 *  no longer be changed or cancelled. One value for list, update and cancel. */
export const PASSED_GRACE_MS = 4 * 3600_000;

const STATE_VALUES = new Set<string>([
  "pending",
  "confirmed",
  "declined",
  "cancelled",
  "unreachable",
  "unresolved",
]);
const REPORTED_VERDICT_VALUES = new Set<string>([
  "confirmed",
  "counter_offer",
  "declined",
  "unreachable",
  "wrong_number",
  "machine",
]);
const ATTEMPTS_STATE_VALUES = new Set<string>([
  "idle",
  "running",
  "scheduled",
  "answered",
  "error",
  "exhausted",
  "cancelled",
]);
const CALLBACK_STATE_VALUES = new Set<string>([
  "none",
  "scheduled",
  "ringing",
  "calling",
  "answered",
  "failed",
  "skipped",
]);
const NOTICE_STATE_VALUES = new Set<string>([
  "none",
  "pending",
  "scheduled",
  "running",
  "done",
  "failed",
  "skipped",
]);
const NOTICE_KIND_VALUES = new Set<string>(NOTICE_KINDS);
const CHANGE_STATE_VALUES = new Set<string>(["none", "proposed", "accepted", "declined", "expired"]);
const REMINDER_STATE_VALUES = new Set<string>([
  "idle",
  "scheduled",
  "ringing",
  "calling",
  "answered",
  "failed",
  "skipped",
]);
const CANCELLED_BY_VALUES = new Set<string>(["consumer", "business", "agent"]);
const CONSUMER_NOTIFY_VALUES = new Set<string>(["call", "app"]);
/** The closed-set text columns, in validation order: [key, allowed values,
 *  nullable]. One loop checks them all with one error shape. */
const CLOSED_SET_FIELDS: ReadonlyArray<
  readonly [typeof RESERVATION_PATCH_KEYS[number], ReadonlySet<string>, boolean]
> = [
  ["attempts_state", ATTEMPTS_STATE_VALUES, false],
  ["callback_state", CALLBACK_STATE_VALUES, false],
  ["notice_state", NOTICE_STATE_VALUES, false],
  ["reminder_state", REMINDER_STATE_VALUES, false],
  ["notice_kind", NOTICE_KIND_VALUES, true],
  ["cancelled_by", CANCELLED_BY_VALUES, true],
  ["consumer_notify", CONSUMER_NOTIFY_VALUES, false],
  ["confirm_notify", CONSUMER_NOTIFY_VALUES, false],
  ["reported_verdict", REPORTED_VERDICT_VALUES, true],
  ["seating", new Set<string>(SEATING_VALUES), false],
  ["change_state", CHANGE_STATE_VALUES, false],
];
const REFERENCE_CODE_RE = /^\d{8}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

function isReservationAlternative(v: unknown): v is ReservationAlternative {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  // "" is the legacy prose-only entry (reservation-alternatives.ts); any
  // other value must be a real place-local HH:mm — the exact shape
  // normalizeAlternatives ever writes.
  if (typeof o.time !== "string" || (o.time !== "" && !HHMM_RE.test(o.time))) return false;
  if ("date" in o && o.date !== undefined && (typeof o.date !== "string" || !ISO_DATE_RE.test(o.date))) {
    return false;
  }
  if ("note" in o && o.note !== undefined && typeof o.note !== "string") return false;
  // An entry always carries a real time or a note — normalizeAlternatives
  // never emits one with neither.
  return o.time !== "" || typeof o.note === "string";
}

function isReservationAttempt(v: unknown): v is ReservationAttempt {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.n === "number" &&
    typeof o.started_at === "string" &&
    (o.conversation_id === null || typeof o.conversation_id === "string") &&
    typeof o.result === "string" &&
    (o.ended_at === undefined || o.ended_at === null || typeof o.ended_at === "string") &&
    (o.duration_secs === undefined || o.duration_secs === null ||
      (typeof o.duration_secs === "number" && Number.isFinite(o.duration_secs) && o.duration_secs >= 0)) &&
    (o.outcome === undefined || o.outcome === null || typeof o.outcome === "string") &&
    (o.summary === undefined || o.summary === null || typeof o.summary === "string") &&
    (o.earlier_round === undefined || typeof o.earlier_round === "boolean")
  );
}

/**
 * The reservation aggregate's runtime shape guard. Rejects an unknown key
 * (closed key set), a wrong-typed value, or a value outside a documented
 * closed set. Returns the same patch back, narrowed to ReservationPatch, so
 * a caller that passed validation never re-checks what this function already
 * confirmed.
 */
export function validateReservationPatch(input: unknown): ReservationValidationResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "reservation patch must be an object" };
  }
  const raw = input as Record<string, unknown>;

  for (const key of Object.keys(raw)) {
    if (!(RESERVATION_PATCH_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `unknown reservation field: ${key}` };
    }
  }

  const patch: ReservationPatch = {};

  for (const key of ["consumer_id", "project_id"] as const) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (typeof v !== "string" || v.length === 0) {
      return { ok: false, error: `${key} must be a non-empty string` };
    }
    patch[key] = v;
  }
  for (const key of ["reserved_at", "updated_at"] as const) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (typeof v !== "string") {
      return { ok: false, error: `${key} must be an ISO timestamp string` };
    }
    patch[key] = v;
  }
  for (
    const key of [
      "confirmed_at",
      "cancelled_at",
      "last_called_at",
      "callback_at",
      "consumer_confirmed_at",
      "next_attempt_at",
      "callback_next_attempt_at",
      "notice_next_at",
      "claimed_at",
      "modification_of",
      "reminder_at",
      "reported_time",
      "change_reserved_at",
      "change_proposed_at",
      "change_expires_at",
      "change_answered_at",
    ] as const
  ) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (!isNullableString(v)) {
      return { ok: false, error: `${key} must be an ISO timestamp string or null` };
    }
    patch[key] = v;
  }
  if ("time_window_minutes" in raw) {
    const v = raw.time_window_minutes;
    if (!(TIME_WINDOW_VALUES as readonly unknown[]).includes(v)) {
      return { ok: false, error: `time_window_minutes must be one of ${TIME_WINDOW_VALUES.join(", ")}` };
    }
    patch.time_window_minutes = v as TimeWindowMinutes;
  }
  if ("party_size" in raw) {
    const v = raw.party_size;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 10) {
      return { ok: false, error: "party_size must be a whole number from 1 to 10" };
    }
    patch.party_size = v;
  }
  if ("change_party_size" in raw) {
    const v = raw.change_party_size;
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 10)) {
      return { ok: false, error: "change_party_size must be a whole number from 1 to 10, or null" };
    }
    patch.change_party_size = v;
  }
  if ("state" in raw) {
    const v = raw.state;
    if (typeof v !== "string" || !STATE_VALUES.has(v)) {
      return { ok: false, error: `state must be one of ${[...STATE_VALUES].join(", ")}` };
    }
    patch.state = v as ReservationState;
  }
  for (
    const key of [
      "notes",
      "last_conversation_id",
      "last_call_state",
      "place_phone",
      "consumer_phone",
      "callback_conversation_id",
      "outcome_note",
      "notice_conversation_id",
      "reminder_conversation_id",
      "run_id",
      "guest_first_name",
      "guest_last_name",
      "confirmed_terms",
      "change_note",
    ] as const
  ) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (!isNullableString(v)) return { ok: false, error: `${key} must be a string or null` };
    patch[key] = v;
  }
  if ("request_id" in raw) {
    const v = raw.request_id;
    if (v !== null && (typeof v !== "string" || !UUID_RE.test(v))) {
      return { ok: false, error: "request_id must be a uuid or null" };
    }
    patch.request_id = v as string | null;
  }
  if ("reference_code" in raw) {
    const v = raw.reference_code;
    if (v !== null && (typeof v !== "string" || !REFERENCE_CODE_RE.test(v))) {
      return { ok: false, error: "reference_code must be an 8-digit string or null" };
    }
    patch.reference_code = v as string | null;
  }
  if ("is_test" in raw) {
    const v = raw.is_test;
    if (typeof v !== "boolean") return { ok: false, error: "is_test must be a boolean" };
    patch.is_test = v;
  }
  for (
    const key of [
      "call_attempts",
      "attempts_planned",
      "negotiation_rounds",
      "callback_attempts",
      "notice_attempts",
      "reminder_attempts",
      "outage_retries",
      "reschedules_today",
    ] as const
  ) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (!isNonNegativeInt(v)) return { ok: false, error: `${key} must be a non-negative integer` };
    patch[key] = v;
  }
  if ("reschedules_day" in raw) {
    const v = raw.reschedules_day;
    if (v !== null && (typeof v !== "string" || !ISO_DATE_RE.test(v))) {
      return { ok: false, error: "reschedules_day must be YYYY-MM-DD or null" };
    }
    patch.reschedules_day = v as string | null;
  }
  for (const [key, values, nullable] of CLOSED_SET_FIELDS) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (nullable && v === null) {
      (patch as Record<string, unknown>)[key] = null;
      continue;
    }
    if (typeof v !== "string" || !values.has(v)) {
      return {
        ok: false,
        error: `${key} must be ${nullable ? "null or " : ""}one of ${[...values].join(", ")}`,
      };
    }
    (patch as Record<string, unknown>)[key] = v;
  }
  if ("alternatives" in raw) {
    const v = raw.alternatives;
    if (!Array.isArray(v) || !v.every(isReservationAlternative)) {
      return {
        ok: false,
        error: "alternatives must be an array of {time, date?, note?} entries",
      };
    }
    patch.alternatives = v as ReservationAlternative[];
  }
  for (const key of ["attempts", "callback_log", "notice_log", "reminder_log"] as const) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (!Array.isArray(v) || !v.every(isReservationAttempt)) {
      return {
        ok: false,
        error: `${key} must be an array of {n, started_at, conversation_id, result} entries`,
      };
    }
    patch[key] = v as ReservationAttempt[];
  }

  return { ok: true, patch };
}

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
export async function expiredChangeIds(admin: SupabaseClient, nowIso: string): Promise<string[]> {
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

export type ReservationWriteArgs =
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
export const GUEST_SHOWN_FIELDS: ReadonlySet<string> = new Set([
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
export type WaitingTicket = SweepRow & {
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
 * (reservation-call-outcome.ts IN_FLIGHT).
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
