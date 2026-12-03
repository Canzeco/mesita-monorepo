// The reservation aggregate — validator + THE write door (MESITA-1280, child
// of MESITA-1247 "Mesita as documents" §C, aggregate 2 of 6 to route). Table:
// public.reservation_tickets — read/written by the LIVE Reservationist agent
// fleet (a1-a4, ElevenLabs-backed) mid-call, not just by form submits.
//
// WRITE-SURFACE RESEARCH (grep `.from("reservation_tickets")` for
// insert/update/upsert/delete across supabase/supabase/functions/, 2026-08-23):
// no `.delete(`/`.upsert(` anywhere — every write is insert or update. 28
// write call sites across 10 files:
//   _shared/reservations/agent-tools.ts (cancelTicket, 1 site — 4 callers share it),
//   eleven-a1-report-outcome (1), eleven-a2-confirm-reservation (4),
//   consumer-web-create-reservation (1 insert), consumer-mcp/index.ts
//   (1 insert; retired in MESITA-2090), consumer-web-update-reservation (1),
//   consumer-web-confirm-reservation (2) — 11 sites routed through
//   writeReservation below; business-web-confirm-reservation (1; retired in
//   MESITA-2090), supabase-cron-retry-reservations
//   (3, all bulk/filtered `.in()`/`.lt()` sweeps) — 4 more sites gated
//   through validateReservationPatch directly (see below for why they don't
//   use writeReservation); and supabase-edgefunc-place-reservation-call (13 — the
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
//     (reservation_tickets_party_size_check: party_size between 1 and 10, MESITA-3622).
//   - consumer_notify, if set, is 'call' | 'app' — the exact DB CHECK
//     (reservation_tickets_consumer_notify_check).
//   - reference_code, if set, matches ^\d{8}$ — not a DB CHECK (the column is
//     plain text; a unique index is what turns a collision into 23505), but
//     the ONLY generator (_shared/reservations/reservation-code.ts's generateReservationCode)
//     produces exactly this shape and the ONE lookup (agent-tools.ts's
//     ticketByCode) requires it — enforcing today's sole producer/consumer
//     contract, the same move consumer-doc.ts made for `code`.
//   - reported_verdict, if set, is one of the 5 values eleven-a1-report-
//     outcome's own VERDICTS list accepts (confirmed/counter_offer/declined/
//     unreachable/wrong_number) — not a DB CHECK (plain text column), but the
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
//   - attempts, if set, is an array of ReservationAttempt ({n, started_at,
//     conversation_id, result}); supabase-edgefunc-place-reservation-call is its
//     only writer.
//
// WHAT THIS VALIDATOR DELIBERATELY DOES NOT DO: couple `state` to
// `reported_verdict`/`alternatives`/`outcome_note` in one invariant. Per this
// issue's own landmine note, those three are written mid-call by
// eleven-a1-report-outcome WITHOUT flipping state (state transitions are
// owned by supabase-edgefunc-place-reservation-call) — but OTHER legitimate patches
// (eleven-a2-confirm-reservation, consumer-web-update-reservation's
// reschedule reset, and business-web-confirm-reservation until MESITA-2090
// retired it) DO set state and
// reported_verdict together in the same write. There is no single rule that
// covers both truths, so this validator type-checks each field independently
// and leaves the "which fields travel together" decision where it already
// correctly lives: in each EF's own business logic, not in the shape guard.
//
// CHANNEL SHAPE: place_phone/consumer_phone are validated as flat nullable
// strings, on purpose — reservation_tickets stores PRE-RESOLVED phone numbers
// for this one ticket's calls, not the place's own {channel,value}+fallbacks[]
// contact configuration (that shape lives on place_profiles.reservation_channel /
// reservation_target, the place aggregate's concern, not this one's).
//
// supabase-edgefunc-place-reservation-call/index.ts (the live Reservationist call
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
  | "wrong_number";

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
 *  kept the original table (MESITA-4073). */
export type NoticeKind = "place_cancel" | "guest_cancel" | "change_declined";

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

/** One placement attempt, written by supabase-edgefunc-place-reservation-call. */
export type ReservationAttempt = {
  n: number;
  started_at: string;
  conversation_id: string | null;
  result: string;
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
const NOTICE_KIND_VALUES = new Set<string>(["place_cancel", "guest_cancel", "change_declined"]);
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
    typeof o.result === "string"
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
  if ("attempts" in raw) {
    const v = raw.attempts;
    if (!Array.isArray(v) || !v.every(isReservationAttempt)) {
      return {
        ok: false,
        error: "attempts must be an array of {n, started_at, conversation_id, result} entries",
      };
    }
    patch.attempts = v as ReservationAttempt[];
  }

  return { ok: true, patch };
}

/** The guest's notify choice, re-read after the reservation is saved.
 *  Push sends only for `app`. A failed read sends nothing. */
export async function readConsumerNotify(
  admin: SupabaseClient,
  id: string,
): Promise<"call" | "app" | null> {
  const { data, error } = await admin
    .from("reservation_tickets")
    .select("consumer_notify")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  const value = (data as { consumer_notify?: string }).consumer_notify;
  return value === "app" || value === "call" ? value : null;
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
     * {state: "pending"}. For a filter this door doesn't model (`.in(...)`,
     * `.or(...)`, a bulk sweep with no single id), call
     * validateReservationPatch directly and build the query yourself — see
     * supabase-cron-retry-reservations. */
    match?: Record<string, string>;
    select?: string;
  };

/**
 * THE reservation write door for single-row inserts/updates. Every insert or
 * by-id update against public.reservation_tickets that doesn't need a
 * multi-row filter goes through this — it is the only place a patch is
 * checked against the aggregate's shape and closed key sets before Postgres
 * ever sees it. `select`, when given, re-reads exactly those columns after
 * the write (matching what each call site already needed); omitted, the
 * write is fire-and-check-error, same as most existing sites.
 */
export async function writeReservation(
  admin: SupabaseClient,
  args: ReservationWriteArgs,
): Promise<ReservationWriteResult> {
  const validated = validateReservationPatch(args.patch);
  if (!validated.ok) return { ok: false, error: validated.error };
  const dbPatch = toPlaceIdPatch(validated.patch as Record<string, unknown>);

  if (args.mode === "insert") {
    if (args.select) {
      const { data, error } = await admin
        .from("reservation_tickets")
        .insert(dbPatch)
        .select(remapPlaceIdSelect(args.select))
        .single();
      if (error) return { ok: false, error: error.message, code: error.code };
      return {
        ok: true,
        row: fromPlaceIdRow(data as unknown as Record<string, unknown>),
      };
    }
    const { error } = await admin.from("reservation_tickets").insert(dbPatch);
    if (error) return { ok: false, error: error.message, code: error.code };
    return { ok: true, row: null };
  }

  let q = admin.from("reservation_tickets").update(dbPatch).eq("id", args.id);
  for (const [col, val] of Object.entries(args.match ?? {})) {
    q = q.eq(remapPlaceIdIdent(col), val);
  }
  if (args.select) {
    const { data, error } = await q.select(remapPlaceIdSelect(args.select)).single();
    if (error) return { ok: false, error: error.message, code: error.code };
    return {
      ok: true,
      row: fromPlaceIdRow(data as unknown as Record<string, unknown>),
    };
  }
  const { error } = await q;
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: null };
}

// ── Raw multi-row and compare-and-swap writes (MESITA-5448) ─────────────────
//
// This file is the one writer of public.reservation_tickets. The statements
// below are the ones the retry cron and the call engine ran inline before:
// filters writeReservation does not model (`.in()`, `.lt()`, `.or()`, bulk
// sweeps). Each takes a patch its caller ALREADY ran through
// validateReservationPatch and runs exactly the chain that caller ran, so
// they deliberately skip the door's validator and place_id remap.

/** Cron 0b: confirmed tables whose change nobody answered and that owe no
 *  notice yet → `patch` (keep the original, change_declined notice owed). */
export async function expireUnansweredChanges(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  nowIso: string,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .eq("change_state", "proposed")
    .eq("state", "confirmed")
    .lte("change_expires_at", nowIso)
    .not("notice_state", "in", "(pending,scheduled,running)")
    .select("id");
}

/** Cron 0b: every other open change proposal past its deadline → `patch`. */
export async function closeUnansweredChanges(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  nowIso: string,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .eq("change_state", "proposed")
    .lte("change_expires_at", nowIso)
    .select("id");
}

/** Cron 1: pending tickets past the expiry floor, not mid-run → `patch`. */
export async function expireStalePending(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .eq("state", "pending")
    .lt("reserved_at", expiryFloor)
    .or("attempts_state.is.null,attempts_state.neq.running")
    .select("id, consumer_id, reference_code, place_id");
}

/** Cron 2: owed notices whose slot passed the expiry floor → `patch`. */
export async function skipMootNotices(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .in("notice_state", ["pending", "scheduled"])
    .lt("reserved_at", expiryFloor)
    .select("id");
}

/** Cron 2: reminders whose slot passed the expiry floor → `patch`. */
export async function skipMootReminders(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expiryFloor: string,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .in("reminder_state", ["scheduled", "idle"])
    .lt("reserved_at", expiryFloor)
    .select("id");
}

/** Cron 3: claims stale since `staleClaim` whose call was never placed
 *  (`convNull` still null, when given) → `patch`. */
export async function reapUnplacedClaims(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  rule: { field: string; states: string[]; convNull: string | null },
  staleClaim: string,
) {
  let q = admin
    .from("reservation_tickets")
    .update(patch)
    .in(rule.field, rule.states)
    .not("claimed_at", "is", null)
    .lt("claimed_at", staleClaim);
  if (rule.convNull) q = q.is(rule.convNull, null);
  return await q.select("id");
}

/** Call engine: claim a ticket's owed notice, compare-and-swap on notice_state. */
export async function claimNoticeLeg(
  admin: SupabaseClient,
  reservationId: string,
  patch: Record<string, unknown>,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .eq("id", reservationId)
    .in("notice_state", ["pending", "scheduled"])
    .select("id");
}

/** Call engine: claim a pending ticket's booking leg unless one is running. */
export async function claimBookingLeg(
  admin: SupabaseClient,
  reservationId: string,
  patch: Record<string, unknown>,
) {
  return await admin
    .from("reservation_tickets")
    .update(patch)
    .eq("id", reservationId)
    .eq("state", "pending")
    .or("attempts_state.is.null,attempts_state.neq.running")
    .select("id");
}
