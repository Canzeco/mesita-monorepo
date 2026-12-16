// EF-side reader for the reservation-agent knobs on app_config.reservations_config
// (Test mode number, limits, reminder, the retry protocol's numbers). Mirrors the coerce in
// apps/web-admin/src/app/(app)/reservations-config/catalog.ts so the admin page and
// the calling EF agree on the shape.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// `number` is the BUSINESS-side test line (what the agent dials instead of a
// place while test mode is on). The retired Playground's guest-side
// `consumerNumber` is not read (MESITA-2144); a stored one is ignored.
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

function coerceTestCallTarget(v: unknown): TestCallTarget {
  return v === "guest" ? "guest" : "number";
}

// Abuse/cost guards (eng-review 2026-08-04): every unit of abuse here is a real
// metered phone call, so the doors are capped. Knobs, not constants — tunable
// from the admin Reservations Config page; enforcement lives in the EFs.
type ReservationLimits = {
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

type ReminderConfig = {
  /** OFF by default — +1 call per confirmed reservation; flipped deliberately. */
  enabled: boolean;
};

/**
 * The numbers of Mesita's calls (MESITA-5563, MESITA-7159; the schedule
 * itself is reservation-retry.ts). Tunable on Admin › Configurations ›
 * Reservations. The old stored `attempts` key stays unread (MESITA-2144).
 */
export type RetryConfig = {
  /** The most booking calls one request may ring, when the first one found
   *  the place closed; a place called while open gets one fewer. Each one is
   *  a metered call. */
  maxAttempts: number;
  /** Minutes between two tries at an open place. */
  betweenMinutes: number;
  /** A closed place is rung again this many minutes after it opens. */
  afterOpeningMinutes: number;
  /** A ticket still unconfirmed this many minutes before the table's time
   *  ends and the guest is told. */
  expireBeforeMinutes: number;
  /** The longest a call Mesita places may last (reservation-legs.ts callLengthOverride). */
  maxCallMinutes: number;
};
// decision (Pato, MESITA-7159): 3, 15, 30 and 5. The 2 hours are Genesis K2.
export const RETRY_SEED: RetryConfig = {
  maxAttempts: 3,
  betweenMinutes: 15,
  afterOpeningMinutes: 30,
  expireBeforeMinutes: 120,
  maxCallMinutes: 5,
};
/** The bounds Admin › Reservations and the save gate accept. */
export const RETRY_BOUNDS = {
  maxAttempts: { min: 1, max: 10 },
  betweenMinutes: { min: 5, max: 240 },
  afterOpeningMinutes: { min: 0, max: 240 },
  expireBeforeMinutes: { min: 0, max: 1440 },
  maxCallMinutes: { min: 2, max: 15 },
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
  const read = (name: keyof RetryConfig): number => {
    const v = r[name];
    const { min, max } = RETRY_BOUNDS[name];
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : RETRY_SEED[name];
  };
  return {
    maxAttempts: read("maxAttempts"),
    betweenMinutes: read("betweenMinutes"),
    afterOpeningMinutes: read("afterOpeningMinutes"),
    expireBeforeMinutes: read("expireBeforeMinutes"),
    maxCallMinutes: read("maxCallMinutes"),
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
