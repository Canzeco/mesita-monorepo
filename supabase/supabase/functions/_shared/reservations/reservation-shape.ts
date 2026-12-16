// The reservation aggregate's shape (MESITA-7030, split from
// reservation-doc.ts): the flat ReservationDoc row, its closed value types,
// the patch key set and the constants every writer shares. Pure: no I/O.
// The door that writes it is reservation-doc.ts; the runtime check of a
// patch is reservation-validate.ts.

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

/** Why a ticket ended with no table, as the guest reads it (MESITA-7176).
 *  Stored with the end itself; the apps hold one sentence per reason. Null on
 *  every other ticket, and on one that ended before the reasons existed.
 *  Also a check on reservations.end_reason. */
export const END_REASONS = [
  // No call was made.
  "no_number", // the place has no number to call
  "test_no_phone", // test mode, with no phone on the account and no test number saved
  "closed", // Reservations is off for the place
  // Mesita's side failed: the line, ElevenLabs, the key, a crash.
  "our_side",
  // Time ran out before the place said yes.
  "out_of_time",
  // A call was made.
  "no_answer", // nobody picked up
  "nobody_books", // a machine, a menu, or nobody who takes reservations
  "wrong_number", // the line is not the place's
  "unread", // someone answered and Mesita could not tell what they said
  "offer_unanswered", // the guest picked none of the place's times
  "offer_gone", // the time the guest picked was taken by then
] as const;
export type EndReason = typeof END_REASONS[number];

type AttemptsState =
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

type NoticeState =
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
type ChangeState = "none" | "proposed" | "accepted" | "declined" | "expired";

type ReminderState =
  | "idle"
  | "scheduled"
  | "ringing"
  | "calling"
  | "answered"
  | "failed"
  | "skipped";

type CancelledBy = "consumer" | "business" | "agent";

type ConsumerNotify = "call" | "app";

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
  /** Why it ended with no table (MESITA-7176); null on any other ticket. */
  end_reason: EndReason | null;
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
type Seating = typeof SEATING_VALUES[number];

// Every field a patch may touch — everything except `id` (server-generated,
// gen_random_uuid() default) and `created_at` (server-stamped, never
// patched). `updated_at` stays IN the set: a `reservations_set_updated_at`
// trigger owns it on every UPDATE regardless. It was kept because
// business-web-confirm-reservation (since deleted) set it in its patch; no
// caller sets it today.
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
  "end_reason",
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
// consumer-doc-patch.ts borrows from FUNCTION_STATE_KEYS/CRENUP_STEP_META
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

/** How long a slot counts as upcoming after its time — you're still at the
 *  table. Past it, a reservation is "passed": it lists under History and can
 *  no longer be changed or cancelled. One value for list, update and cancel. */
export const PASSED_GRACE_MS = 4 * 3600_000;
