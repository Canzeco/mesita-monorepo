// EF-side reader for the reservation-agent knobs on app_config.reservations_config
// (Test mode number, limits, reminder, the retry protocol's numbers). Mirrors the coerce in
// apps/web-admin/src/app/(app)/reservations-config/catalog.ts so the admin page and
// the calling EF agree on the shape.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// `number` is the BUSINESS-side test line (what the agent dials instead of a
// place while test mode is on). The retired Playground's guest-side
// `consumerNumber` is no longer read (MESITA-2144); a stored one is ignored.
/**
 * Who a1 rings for the place while testing (MESITA-4149, Pato: consultants
 * test on their own phones, "no quiero poner su número en la consola"):
 *   "number"  the test line typed in Admin › Configurations › Reservations
 *   "guest"   the phone of the guest who made the reservation, so each tester
 *             plays the restaurant on their own phone
 * `enabled: false` is production: the place's real number.
 */
export type TestCallTarget = "number" | "guest";
export type TestCall = { enabled: boolean; number: string; target: TestCallTarget };

export function coerceTestCallTarget(v: unknown): TestCallTarget {
  return v === "guest" ? "guest" : "number";
}

// Abuse/cost guards (eng-review 2026-08-04): every unit of abuse here is a real
// metered phone call, so the doors are capped. Knobs, not constants — tunable
// from the admin Reservations Config page; enforcement lives in the EFs.
export type ReservationLimits = {
  /** Reschedules per ticket per day — each one resets call_attempts (= buys place calls). */
  reschedulesPerTicketPerDay: number;
  /** Outbound PLACE calls per place per day (booking + notices), any ticket. */
  placeCallsPerPlacePerDay: number;
  /** Hard stop: no outbound reservation call of any kind while on. */
  killSwitch: boolean;
};
export const LIMITS_SEED: ReservationLimits = {
  reschedulesPerTicketPerDay: 3,
  placeCallsPerPlacePerDay: 10,
  killSwitch: false,
};

export type ReminderConfig = {
  /** OFF by default — +1 call per confirmed reservation; flipped deliberately. */
  enabled: boolean;
};

/**
 * The retry protocol's two numbers (Genesis K2, MESITA-5563; the schedule
 * itself is reservation-retry.ts). Tunable on Admin › Reservations. The old
 * stored `attempts` key stays unread (MESITA-2144).
 */
export type RetryConfig = {
  /** Booking calls one ticket may ring: now, 5 minutes later, then by the
   *  place's opening hours. Each one is a metered call. */
  maxAttempts: number;
  /** A ticket still unconfirmed this many minutes before the table's time
   *  ends as expired and the guest is told. */
  expireBeforeMinutes: number;
};
// decision (MESITA-5563): 6 tries = now, 5 minutes later, then four
// half-hour tries while the place is open. The spec fixes the 2 hours and
// leaves the count to configuration.
export const RETRY_SEED: RetryConfig = { maxAttempts: 6, expireBeforeMinutes: 120 };
/** The bounds Admin › Reservations and the save gate accept. */
export const RETRY_BOUNDS = {
  maxAttempts: { min: 1, max: 20 },
  expireBeforeMinutes: { min: 0, max: 1440 },
} as const;

export type ReservationsCallConfig = {
  testCall: TestCall;
  limits: ReservationLimits;
  reminder: ReminderConfig;
  retry: RetryConfig;
};

// Current testing seed — while under test the agent dials this ONE number for
// EVERY reservation instead of any real place. Ships ENABLED so a config row that
// predates the knob (or a reset) can never fall through to a real place. Mirror of
// TEST_CALL_SEED in the web-admin catalog.
export const TEST_CALL_SEED: TestCall = { enabled: true, number: "+524445499597", target: "number" };

/**
 * Coerce the stored reservations_config jsonb into the agent-runtime knobs.
 * Anything missing/malformed resolves to the safe default (test mode on, the test
 * line) — the calling path must never crash on a bad row, and must never default
 * into ringing a real place.
 */
export function coerceReservationsCallConfig(raw: unknown): ReservationsCallConfig {
  const c = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const t = c.testCall && typeof c.testCall === "object" && !Array.isArray(c.testCall)
    ? c.testCall as Record<string, unknown>
    : {};
  return {
    testCall: {
      enabled: typeof t.enabled === "boolean" ? t.enabled : TEST_CALL_SEED.enabled,
      number: typeof t.number === "string" && t.number.trim()
        ? t.number.trim()
        : TEST_CALL_SEED.number,
      target: coerceTestCallTarget(t.target),
    },
    limits: coerceLimits(c.limits),
    reminder: coerceReminder(c.reminder),
    retry: coerceRetry(c.retry),
  };
}

/** A stored `retry` as the protocol's numbers; anything missing, malformed or
 *  outside RETRY_BOUNDS reads as the seed. */
export function coerceRetry(raw: unknown): RetryConfig {
  const r = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const within = (v: unknown, b: { min: number; max: number }, seed: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max ? v : seed;
  return {
    maxAttempts: within(r.maxAttempts, RETRY_BOUNDS.maxAttempts, RETRY_SEED.maxAttempts),
    expireBeforeMinutes: within(
      r.expireBeforeMinutes,
      RETRY_BOUNDS.expireBeforeMinutes,
      RETRY_SEED.expireBeforeMinutes,
    ),
  };
}

/**
 * Read app_config.reservations_config and say whether the read worked. A row
 * with no config is a good read of the seeds; a read error is not, and a
 * caller that ends or retries tickets by the retry numbers must not go on
 * with the seeds in their place (MESITA-5641).
 */
export async function readReservationsConfig(
  admin: SupabaseClient,
): Promise<{ ok: true; config: ReservationsCallConfig } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("app_config")
    .select("reservations_config")
    .eq("id", 1)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  return { ok: true, config: coerceReservationsCallConfig(data?.reservations_config) };
}

/** Read app_config.reservations_config and coerce it (a failed read = the safe default). */
export async function loadReservationsConfig(
  admin: SupabaseClient,
): Promise<ReservationsCallConfig> {
  const read = await readReservationsConfig(admin);
  return read.ok ? read.config : coerceReservationsCallConfig(undefined);
}

function coerceReminder(raw: unknown): ReminderConfig {
  const r = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return { enabled: r.enabled === true };
}

function coerceLimits(raw: unknown): ReservationLimits {
  const l = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const posInt = (v: unknown, seed: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.min(Math.trunc(v), 1000) : seed;
  return {
    reschedulesPerTicketPerDay: posInt(
      l.reschedulesPerTicketPerDay,
      LIMITS_SEED.reschedulesPerTicketPerDay,
    ),
    placeCallsPerPlacePerDay: posInt(
      l.placeCallsPerPlacePerDay,
      LIMITS_SEED.placeCallsPerPlacePerDay,
    ),
    killSwitch: typeof l.killSwitch === "boolean" ? l.killSwitch : LIMITS_SEED.killSwitch,
  };
}
