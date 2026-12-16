// The guest's monthly reservation cap (MESITA-2555, MESITA-7158).
//
// Every reservation is a real, metered phone call to a place, so one guest
// gets a fixed number of requests per calendar month, Mexico City's month
// (reservation-book.ts, zoneMonthStart with DEFAULT_ZONE). Every request
// counts, whatever it became: cancelled, declined and unanswered ones too.
// Only test bookings (is_test) stay out, and a move of a ticket costs nothing.
//
// The number is app_limits' row MONTHLY_LIMIT_KEY, Pato's on Admin › System ›
// Limits: one number for every guest, whatever their Plan, while Mesita One
// is off. limit_take never counts this key; the tickets are the count
// (reservation_insert_capped, reservationsThisMonth).
// consumers.reservation_cap_override, when set, replaces the number for that
// one guest; no admin screen sets it.
//
// The guest app matches RESERVATION_LIMIT_CODE: mobile
// (features/reservations/api.ts) prints its own copy of
// RESERVATION_LIMIT_MESSAGE, so change that copy with this one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { LimitKey } from "../core/limits.ts";

export const MONTHLY_LIMIT_KEY = "reservations_per_guest_month" as const satisfies LimitKey;

/** The operator override's range; the database CHECK holds the same. */
export const RESERVATION_CAP_OVERRIDE_MAX = 1000;

export const RESERVATION_LIMIT_CODE = "reservation_limit_reached";

export const RESERVATION_LIMIT_MESSAGE =
  "You've reached this month's reservation limit.";

/** A usable override, or null: an integer 0..RESERVATION_CAP_OVERRIDE_MAX. */
export function readCapOverride(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 &&
      v <= RESERVATION_CAP_OVERRIDE_MAX
    ? v
    : null;
}

/** This guest's cap this month: their override, else the number on Admin ›
 *  System › Limits. Null when that limit is switched off or has no row: no
 *  cap, as limit_take reads every other limit. A read that fails throws: a
 *  door that places a paid call never goes past a number it could not read. */
export async function monthlyReservationCap(
  admin: SupabaseClient,
  guest: { reservation_cap_override?: unknown } | null | undefined,
): Promise<number | null> {
  const override = readCapOverride(guest?.reservation_cap_override);
  if (override !== null) return override;
  const { data, error } = await admin.from("app_limits").select("max, enabled").eq("key", MONTHLY_LIMIT_KEY).maybeSingle();
  if (error) throw new Error(`app_limits: ${error.message}`);
  const row = data as { max: number; enabled: boolean } | null;
  return row?.enabled ? row.max : null;
}
