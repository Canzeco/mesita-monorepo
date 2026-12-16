// Belt 2 of the reservation door (MESITA-7030, split from reservation-doc.ts,
// whose header explains the two belts and every invariant checked here):
// validateReservationPatch, the runtime shape guard every patch passes
// before it reaches Postgres. Pure: no I/O.

import { isNullableString } from "../core/doc-schema.ts";
import {
  END_REASONS,
  NOTICE_KINDS,
  RESERVATION_PATCH_KEYS,
  type ReservationAlternative,
  type ReservationAttempt,
  type ReservationPatch,
  type ReservationState,
  SEATING_VALUES,
  TIME_WINDOW_VALUES,
  type TimeWindowMinutes,
} from "./reservation-shape.ts";

// ── validateReservationPatch — belt 2 ──────────────────────────────────────

type ReservationValidationResult =
  | { ok: true; patch: ReservationPatch }
  | { ok: false; error: string };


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
  ["end_reason", new Set<string>(END_REASONS), true],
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
