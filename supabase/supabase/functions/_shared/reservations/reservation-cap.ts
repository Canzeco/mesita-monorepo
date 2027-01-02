// The guest's monthly reservation cap (MESITA-2555, MESITA-7158).
//
// Every reservation is a real, metered phone call to a place, so one guest
// gets a fixed number of requests per calendar month, Mexico City's month
// (zoneMonthStart with DEFAULT_ZONE). Every request counts, whatever it
// became, and so does every change the guest asks for, since it rings the
// place again (Pato, MESITA-7258). Only test bookings (is_test) stay out. It
// is the one limit on a guest's reservations: no daily one, none per ticket.
//
// The number is app_limits' row MONTHLY_LIMIT_KEY, Pato's on Admin ›
// Settings › Reservations: one number for every guest. limit_take never
// counts this key;
// reservation_month_used does, for the booking (reservation_insert_capped),
// the change (reservation_move_take) and the number the guest reads
// (reservationsThisMonth).
// consumers.reservation_cap_override, when set, replaces the number for that
// one guest; no admin screen sets it.
//
// The guest app matches RESERVATION_LIMIT_CODE: mobile
// (features/reservations/api.ts) prints its own copy of
// RESERVATION_LIMIT_MESSAGE, so change that copy with this one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { limitGiveBack, type LimitKey, limitSubjectId } from "../core/limits.ts";
import { DEFAULT_ZONE, zoneMonthStart } from "../core/local-time.ts";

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
 *  Settings › Reservations. Null when that limit is switched off or has no
 *  row: no cap, as limit_take reads every other limit. A read that fails
 *  throws: a door that places a paid call never goes past a number it could
 *  not read. */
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

/** How many of this month's reservations the guest has used: the month is
 *  Mexico City's (MESITA-3626), and every request and every change counts;
 *  only test tickets stay out (MESITA-7158, MESITA-7258). The database's own
 *  count, the one the booking and the change are refused by. */
export async function reservationsThisMonth(
  admin: SupabaseClient,
  consumerId: string,
  monthStartIso: string,
): Promise<number> {
  const { data, error } = await admin.rpc("reservation_month_used", { p_consumer_id: consumerId, p_month_start: monthStartIso });
  if (error) throw new Error(`reservation_month_used: ${error.message}`);
  return typeof data === "number" ? data : 0;
}

/**
 * Counts one change the guest asks for against their month, before it is
 * written. `refusal` is the answer to send: 409 past the cap, or 500 when the
 * count could not be asked, since a change rings the place on a paid call.
 * `ref` names the recorded change, for giveBackMove.
 */
export async function takeMove(
  admin: SupabaseClient,
  consumerId: string,
  now: Date = new Date(),
): Promise<{ refusal: Response } | { refusal: null; ref: string }> {
  const ref = crypto.randomUUID();
  const failed = (error: string) => {
    console.error("[consumer-reservation-update]", JSON.stringify({ outcome: "limit_failed", error }));
    return { refusal: json({ ok: false, error: "Couldn't change the reservation. Try again." }, 500) };
  };
  try {
    const { data: guest, error: guestErr } = await admin.from("consumers").select("reservation_cap_override").eq("id", consumerId).maybeSingle();
    if (guestErr) return failed(guestErr.message);
    const { data, error } = await admin.rpc("reservation_move_take", {
      p_consumer_id: consumerId,
      p_month_start: zoneMonthStart(now, DEFAULT_ZONE).toISOString(),
      p_cap: await monthlyReservationCap(admin, guest),
      p_ref: ref,
    });
    if (error) return failed(error.message);
    const take = data as { ok?: boolean; code?: string; limit?: number } | null;
    if (take?.ok) return { refusal: null, ref };
    if (take?.code !== RESERVATION_LIMIT_CODE) return failed("unknown answer");
    return { refusal: json({ ok: false, code: RESERVATION_LIMIT_CODE, error: RESERVATION_LIMIT_MESSAGE, limit: take.limit }, 409) };
  } catch (e) {
    return failed(errorMessage(e));
  }
}

/** The change was not written: it does not count. Never throws. */
export async function giveBackMove(admin: SupabaseClient, consumerId: string, ref: string): Promise<void> {
  try {
    const back = await limitGiveBack(admin, MONTHLY_LIMIT_KEY, limitSubjectId(consumerId), ref);
    if (!back.ok) console.error("[consumer-reservation-update]", JSON.stringify({ outcome: "limit_give_back_failed", error: back.error }));
  } catch (e) {
    console.error("[consumer-reservation-update]", JSON.stringify({ outcome: "limit_give_back_failed", error: errorMessage(e) }));
  }
}
