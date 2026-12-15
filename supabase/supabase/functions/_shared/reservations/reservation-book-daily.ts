// The daily create limit of consumer-reservation-create (MESITA-6606,
// MESITA-7061: split from reservation-book.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { RESERVATION_LIMIT_CODE } from "./reservation-cap.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";

/** The daily create limit (MESITA-6606): app_limits' number, Pato's on
 *  Admin › Limits, rolling 24 hours, by the guest's id. */
export const DAILY_CREATE_LIMIT_KEY = "reservation_creates_per_guest_day" as const;

/** What a guest over the daily limit reads when a client prints `error`.
 *  The code is the monthly cap's (RESERVATION_LIMIT_CODE), which every
 *  guest app already treats as a cap refusal; `window: "day"` and
 *  `retry_at` tell the two apart. */
export const DAILY_CREATE_LIMIT_MESSAGE = "You've reached today's reservation limit. Try again later.";

/**
 * One slot of the guest's daily creates. `refusal` is the answer to send:
 * 409 `reservation_limit_reached` with `window: "day"` and `retry_at` (when
 * a slot frees; limit_take logs the hit in app_limit_hits), or 500 when the
 * take could not be asked: a door that places a paid call never goes past a
 * limit it could not read. `took` is true when this call recorded a new
 * take (not a repeat of the same request_id inside the window, and not a
 * limit that is off), so only that take is ever given back.
 */
export async function takeDailyCreate(
  admin: SupabaseClient,
  consumerId: string,
  requestId: string | null,
): Promise<{ refusal: Response | null; took: boolean }> {
  const take = await limitTake(admin, DAILY_CREATE_LIMIT_KEY, limitSubjectId(consumerId), requestId ?? undefined);
  if (take.status === "allowed") return { refusal: null, took: take.again !== true };
  if (take.status === "refused") {
    console.log("[consumer-reservation-create]", JSON.stringify({ outcome: "daily_limit", retry_at: take.retryAt }));
    return {
      refusal: json({
        ok: false,
        code: RESERVATION_LIMIT_CODE,
        window: "day",
        error: DAILY_CREATE_LIMIT_MESSAGE,
        retry_at: take.retryAt,
      }, 409),
      took: false,
    };
  }
  console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_failed", error: take.error }));
  return { refusal: json({ ok: false, error: "Couldn't make the reservation. Try again." }, 500), took: false };
}

/** Gives the daily slot back when the insert made no ticket (a replay, a
 *  live ticket already here, the monthly cap, an error): by the request_id
 *  when there is one, else the guest's newest take. Never throws: a slot
 *  that could not be given back only errs toward fewer creates. */
export async function giveBackDailyCreate(admin: SupabaseClient, consumerId: string, requestId: string | null): Promise<void> {
  try {
    const back = await limitGiveBack(admin, DAILY_CREATE_LIMIT_KEY, limitSubjectId(consumerId), requestId ?? undefined);
    if (!back.ok) console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_give_back_failed", error: back.error }));
  } catch (e) {
    console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_give_back_failed", error: e instanceof Error ? e.message : String(e) }));
  }
}
