// Reservations Config catalog — the human-facing names behind the reservation agent.
//
// Mesita books tables with the Reservationist: a Supabase function briefs an
// ElevenLabs voice agent with the place + the guest's parameters, then the agent
// phones the place over Twilio and holds the table. This page is where an operator
// tunes that agent — the number it calls while we test, how hard it retries, and
// the booking channel (phone — voice-only since MESITA-842 / MESITA-839).
//
// Every place carries ONE selected reservation endpoint, in the typed pair
// place_profiles.reservation_channel / reservation_target (MESITA-1208 moved
// it out of the products jsonb; MESITA-1211 dropped the leftovers) — the
// address the Reservationist dials. The Enricher seeds phone from
// place_profiles.phone.
// WhatsApp / Instagram are not serving paths (no Twilio Messages.json; fleet
// is voice-only).
//
// The blob is read and saved through admin-config-get / admin-config-update
// (section `reservations`). The channel is phone, fixed in
// code (MESITA-2144). The testCall knob and the retry numbers are read by the
// calling orchestration; they persist through the same whole-blob save.

export type ReservationsConfig = {
  /**
   * Testing override. While enabled, EVERY reservation call dials the test
   * `number` (target "number") or the phone of the guest who booked (target
   * "guest") instead of the place's real line — no matter which place the
   * guest booked — so we never ring a real business during testing (reserve
   * from the consumer app to test end-to-end).
   */
  testCall: { enabled: boolean; number: string; target: TestCallTarget };
  /**
   * TESTING ONLY. While on, the consumer reservation EF skips the
   * monthly reservation cap (_shared/reservations/reservation-cap.ts) for EVERY consumer,
   * so a tester can keep booking past it. Off in any real run — the cap is
   * the abuse guard on metered calls.
   */
  unlimitedReservations: boolean;
  /**
   * Abuse/cost guards (eng-review 2026-08-04). Every unit of abuse in this
   * system is a REAL metered phone call, so the doors are capped: reschedules
   * per ticket per day (each one resets call_attempts = buys place calls),
   * outbound place calls per place per day (booking + notices share the
   * meter), and the kill switch — a hard stop on ALL outbound reservation
   * calls, parked (not dropped) so flipping it back resumes within a minute.
   * NO CONTROLS since MESITA-2122 — carried at the seeds, still read by the EFs.
   */
  limits: {
    reschedulesPerTicketPerDay: number;
    placeCallsPerPlacePerDay: number;
    killSwitch: boolean;
  };
  /**
   * Leg 7 reminder call. Off; no control since MESITA-2122 — each confirmed
   * reservation would become one extra a2 call (~3 h before the slot).
   */
  reminder: { enabled: boolean };
  /**
   * The retry protocol's two numbers (MESITA-5563). The schedule is fixed in
   * supabase/functions/_shared/reservations/reservation-retry.ts: a call now,
   * one 5 minutes later, one 30 minutes after the place next opens, then
   * every 30 minutes while it is open. `maxAttempts` caps the calls;
   * a reservation still unconfirmed `expireBeforeMinutes` before its time
   * ends as expired and the guest is told.
   */
  retry: { maxAttempts: number; expireBeforeMinutes: number };
};

/**
 * Mirror of RETRY_SEED and RETRY_BOUNDS in the EFs' reservations-config.ts.
 * Held equal by a test on each side (MESITA-5641): a copy that drifted would
 * read a valid stored number as out of range and save the seed over it.
 */
export const RETRY_SEED = { maxAttempts: 6, expireBeforeMinutes: 120 };
export const RETRY_BOUNDS = {
  maxAttempts: { min: 1, max: 20 },
  expireBeforeMinutes: { min: 0, max: 1440 },
} as const;

export type RetryKey = keyof ReservationsConfig["retry"];

/** Why a retry number cannot be saved, or null. The save EF refuses the same
 *  numbers (normalizeConfig); the page says so before the request. */
export function retryError(key: RetryKey, value: number): string | null {
  const b = RETRY_BOUNDS[key];
  return Number.isInteger(value) && value >= b.min && value <= b.max
    ? null
    : `Enter a whole number from ${b.min} to ${b.max}.`;
}

/** True while either retry number is one the save EF would refuse. */
export function retryInvalid(retry: ReservationsConfig["retry"]): boolean {
  return (
    retryError("maxAttempts", retry.maxAttempts) !== null ||
    retryError("expireBeforeMinutes", retry.expireBeforeMinutes) !== null
  );
}

/**
 * What a typed retry draft becomes. Digits only; a whole number is taken as
 * typed, in range or not, so the field can say it is out of range (a clamp
 * would save a number nobody typed). An empty draft is unfinished: null.
 */
export function retryDraftNumber(raw: string): number | null {
  const body = raw.trim();
  return /^\d{1,6}$/.test(body) ? Number(body) : null;
}

/** Minutes as hours and minutes: 90 is "1 hour 30 minutes", 120 is "2 hours". */
export function hoursAndMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 0 ? "" : h === 1 ? "1 hour" : `${h} hours`;
  const mins = m === 1 ? "1 minute" : `${m} minutes`;
  if (h === 0) return mins;
  return m === 0 ? hours : `${hours} ${mins}`;
}

/** One reservation the operator must look at — see the get EF's feed query. */
export type NeedsAttentionRow = {
  id: string;
  reference_code: string | null;
  state: string;
  reserved_at: string;
  last_call_state: string | null;
  notice_state: string | null;
  notice_kind: string | null;
  attempts_state: string | null;
  callback_state: string | null;
  reminder_state: string | null;
  consumer_confirmed_at: string | null;
  is_test: boolean | null;
};

const LIMITS_SEED = {
  reschedulesPerTicketPerDay: 3,
  placeCallsPerPlacePerDay: 10,
  killSwitch: false,
};

// Current testing seed (Pato, 2026-07-17): while the agent is under test it dials
// this one number for EVERY reservation instead of any real place. Fully editable
// from the admin page — this is only what the page (and a fresh/reset config row)
// starts from. Ships ON so a missing config can never fall through to a real place.
const TEST_CALL_SEED = {
  enabled: true,
  number: "+524445499597",
  target: "number" as TestCallTarget,
};

/**
 * Who a1 rings for the place while testing (MESITA-4149): the test line, or the
 * phone of the guest who made the reservation (each tester plays the
 * restaurant on their own phone). Mirror of TestCallTarget in
 * supabase/functions/_shared/reservations-config.ts.
 */
export type TestCallTarget = "number" | "guest";

/** The three call modes the Testing card offers; production = test mode off. */
export type CallMode = "number" | "guest" | "production";

export function callMode(t: ReservationsConfig["testCall"]): CallMode {
  return !t.enabled ? "production" : t.target;
}

export function withCallMode(
  t: ReservationsConfig["testCall"],
  mode: CallMode,
): ReservationsConfig["testCall"] {
  return mode === "production"
    ? { ...t, enabled: false }
    : { ...t, enabled: true, target: mode };
}

/** The Test number field is required only when calls go to it. */
export function testNumberInvalid(t: ReservationsConfig["testCall"]): boolean {
  return callMode(t) === "number" && !looksLikePhone(t.number);
}

export const DEFAULT_CONFIG: ReservationsConfig = {
  testCall: { ...TEST_CALL_SEED },
  unlimitedReservations: false,
  limits: { ...LIMITS_SEED },
  reminder: { enabled: false },
  retry: { ...RETRY_SEED },
};

/**
 * A loose E.164 check: a leading + and 8–15 digits. Good enough to stop a typo
 * from being saved as the test number; the real validity check is placing a call.
 */
export function looksLikePhone(v: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(v.trim());
}

/**
 * Coerce whatever the row holds into a renderable config. Anything malformed
 * resolves to the default — the page must always be usable, never a blank screen.
 * Mirrors normalizeConfig in the update EF (which is the strict gate on save).
 * Retired keys a stored row may still carry (priority, disabled, attempts,
 * testCall.consumerNumber) are not read.
 */
export function coerceConfig(raw: unknown): ReservationsConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return DEFAULT_CONFIG;
  const c = raw as Record<string, unknown>;

  const testRaw =
    c.testCall && typeof c.testCall === "object" && !Array.isArray(c.testCall)
      ? (c.testCall as Record<string, unknown>)
      : {};

  return {
    testCall: {
      enabled:
        typeof testRaw.enabled === "boolean"
          ? testRaw.enabled
          : TEST_CALL_SEED.enabled,
      number:
        typeof testRaw.number === "string"
          ? testRaw.number.trim()
          : TEST_CALL_SEED.number,
      target: testRaw.target === "guest" ? "guest" : "number",
    },
    unlimitedReservations: c.unlimitedReservations === true,
    limits: coerceLimits(c.limits),
    reminder: coerceReminder(c.reminder),
    retry: coerceRetry(c.retry),
  };
}

/** A stored `retry`; a number missing, fractional or outside its bounds reads
 *  as the seed, as the calling EF reads it. */
function coerceRetry(raw: unknown): ReservationsConfig["retry"] {
  const r =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const within = (v: unknown, b: { min: number; max: number }, seed: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max
      ? v
      : seed;
  return {
    maxAttempts: within(
      r.maxAttempts,
      RETRY_BOUNDS.maxAttempts,
      RETRY_SEED.maxAttempts,
    ),
    expireBeforeMinutes: within(
      r.expireBeforeMinutes,
      RETRY_BOUNDS.expireBeforeMinutes,
      RETRY_SEED.expireBeforeMinutes,
    ),
  };
}

function coerceReminder(raw: unknown): ReservationsConfig["reminder"] {
  const r =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return { enabled: r.enabled === true };
}

function coerceLimits(raw: unknown): ReservationsConfig["limits"] {
  const l =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const posInt = (v: unknown, seed: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 1
      ? Math.trunc(v)
      : seed;
  return {
    reschedulesPerTicketPerDay: posInt(
      l.reschedulesPerTicketPerDay,
      LIMITS_SEED.reschedulesPerTicketPerDay,
    ),
    placeCallsPerPlacePerDay: posInt(
      l.placeCallsPerPlacePerDay,
      LIMITS_SEED.placeCallsPerPlacePerDay,
    ),
    killSwitch: l.killSwitch === true,
  };
}
