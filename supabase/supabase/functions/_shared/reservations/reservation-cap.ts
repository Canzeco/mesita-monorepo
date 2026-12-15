// The guest's monthly reservation cap (MESITA-2555).
//
// Every reservation is a real, metered phone call to a place, so one guest
// gets a fixed number of them per calendar month, Mexico City's month
// (reservation-book.ts, zoneMonthStart with DEFAULT_ZONE); test tickets and
// tickets in UNCOUNTED_STATES do not count. The number depends on the guest's Plan
// (consumers.plan: 'free' or 'premium', which every screen labels Pro).
// consumers.reservation_cap_override, when set, replaces the plan's number for
// that one guest (null = the plan's); no admin screen sets it.
//
// The plan table lives here, not in app_config: the phone's Me › Plan prints
// the cap the server answers, so the page can never promise a cap the server
// does not enforce.
//
// The guest app matches RESERVATION_LIMIT_CODE: mobile
// (features/reservations/api.ts) prints its own copy of
// RESERVATION_LIMIT_MESSAGE, so change that copy with this one.

/** Reservations a month, by stored plan value. */
// Reservation TICKETS a month: Free 10, the same as Pro (MESITA-6959, Pato,
// 2026-12-14: Mesita One is off at launch, so no guest meets a paywall on
// reservations). Pro is the paid guest plan (PRO_PRICE_CENTS,
// _shared/consumers/guest-plan.ts); the caller passes the plan that applies NOW
// (effectivePlan), not the stored column.
export const RESERVATION_CAP_BY_PLAN = {
  free: 10,
  premium: 10,
} as const;

/** Free's cap: what a guest with no plan, or an unknown one, gets. */
export const MONTHLY_RESERVATION_CAP = RESERVATION_CAP_BY_PLAN.free;

/** The operator override's range; the database CHECK holds the same. */
export const RESERVATION_CAP_OVERRIDE_MAX = 1000;

export const RESERVATION_LIMIT_CODE = "reservation_limit_reached";

export const RESERVATION_LIMIT_MESSAGE =
  "You've reached this month's reservation limit.";

/** The plan's cap; anything but 'premium' reads as Free. */
function planReservationCap(plan: unknown): number {
  return plan === "premium" ? RESERVATION_CAP_BY_PLAN.premium : RESERVATION_CAP_BY_PLAN.free;
}

/** A usable override, or null: an integer 0..RESERVATION_CAP_OVERRIDE_MAX. */
export function readCapOverride(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 &&
      v <= RESERVATION_CAP_OVERRIDE_MAX
    ? v
    : null;
}

/** The cap consumer-reservation-create enforces for this guest. */
export function monthlyReservationCap(
  guest: { plan?: unknown; reservation_cap_override?: unknown } | null | undefined,
): number {
  return readCapOverride(guest?.reservation_cap_override) ?? planReservationCap(guest?.plan);
}

/** States that never count toward the monthly cap (MESITA-3958): the guest
 *  cancelled, or Mesita could not book the table. */
export const UNCOUNTED_STATES = ["cancelled", "declined", "unreachable", "unresolved"] as const;
/** PostgREST `not in` list for UNCOUNTED_STATES. */
export const UNCOUNTED_STATES_FILTER = `(${UNCOUNTED_STATES.join(",")})`;
