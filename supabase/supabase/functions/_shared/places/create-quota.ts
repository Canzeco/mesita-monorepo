// Adding a place: the daily limit per account, and the Add sheet's preview
// meter.
//
// THE DAILY ADD LIMIT (MESITA-5764, Genesis M3). How many places one account
// may start adding in a day is the limit `places_added_per_account_day`
// (public.app_limits, Pato's to edit in Security › Limits; a change applies
// at the next take, no deploy). Every door that adds a place takes one slot
// through limit_take (_shared/core/limits.ts) before anything is spent:
//
//   consumer-place-create-start  the paid add, before Stripe is asked
//                                (place-create-payment.ts, startPlaceCreate)
//   consumer-place-create        the free add, before Google is asked
//                                (create-place-gates.ts, consumerCreateGate)
//   business-place-create        Business › Add and claim, before Google
//                                (business/create-place-gate.ts)
//
// The subject is the auth user's id, so the Consumer App and the Business
// Console share one count. A refusal is a hit row in app_limit_hits (the
// Limits page's hits list) and answers `create_quota_exceeded`. This is the
// only daily count of adds: nothing else counts them per day.
//
// Fail-closed: a take that cannot be asked refuses the add (the same DB
// being down would fail the add moments later anyway).
//
// THE PREVIEW METER. The Add sheet's preview (consumer-places-suggest) is one
// Google Details call before any add, so a signed-in guest's previews are
// metered here over public.place_creation_attempts: a rolling 24 h window,
// Configurations › Creation › "Guest previews per day"
// (`enrichConsumerCreatesPerDay`). It counts previews, not adds.
// Insert-then-count makes a burst see itself; a refused attempt deletes its
// own row so retries don't extend the lockout.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type LimitTake, limitSubjectId, limitTake } from "../core/limits.ts";

export const PLACES_ADDED_LIMIT = "places_added_per_account_day" as const;

/** The refusal every add door answers past the daily limit. */
export const DAILY_ADD_REFUSAL = {
  code: "create_quota_exceeded",
  error: "You've reached the daily limit for adding new places. Try again tomorrow.",
} as const;

/** One slot of today's adds for this account (an auth user id). */
export async function takePlaceAddSlot(admin: SupabaseClient, accountId: string): Promise<LimitTake> {
  try {
    return await limitTake(admin, PLACES_ADDED_LIMIT, limitSubjectId(accountId));
  } catch (err) {
    return { status: "failed", error: `limit_take: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** A take that did not allow, as the free doors' answer: 429 past the limit
 *  (with when a slot frees), 500 when the take could not be asked. */
export function addSlotRefusal(take: Exclude<LimitTake, { status: "allowed" }>): Response {
  if (take.status === "refused") {
    return json({ ok: false, ...DAILY_ADD_REFUSAL, retry_at: take.retryAt }, 429);
  }
  return json({ ok: false, error: `create_quota: ${take.error}` }, 500);
}

/** takePlaceAddSlot for the free and Business doors. */
export async function consumeDailyAddSlot(
  admin: SupabaseClient,
  accountId: string,
): Promise<{ ok: true } | { ok: false; refused: boolean; response: Response }> {
  const take = await takePlaceAddSlot(admin, accountId);
  if (take.status === "allowed") return { ok: true };
  return { ok: false, refused: take.status === "refused", response: addSlotRefusal(take) };
}

// ── The preview meter ────────────────────────────────────────────────────

const PREVIEW_CALLER = "consumer-places-suggest";

export async function consumePreviewQuota(
  admin: SupabaseClient,
  consumerId: string,
  googlePlaceId: string,
  perDay: number,
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const reject = (status: number, body: Record<string, unknown>) => ({
    ok: false as const,
    response: json({ ok: false, ...body }, status),
  });

  // 1) Record the attempt (before counting — see the burst note above).
  const { data: attempt, error: insErr } = await admin
    .from("place_creation_attempts")
    .insert({ consumer_id: consumerId, google_place_id: googlePlaceId, caller: PREVIEW_CALLER })
    .select("id")
    .single();
  if (insErr || !attempt) {
    return reject(500, { error: `preview_quota: ${insErr?.message ?? "no row"}` });
  }

  // 2) Count the rolling window, own attempt included.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: cntErr } = await admin
    .from("place_creation_attempts")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", consumerId)
    .eq("caller", PREVIEW_CALLER)
    .gte("created_at", since);
  if (cntErr || count === null) {
    await withdrawAttempt(admin, attempt.id);
    return reject(500, { error: `preview_quota: ${cntErr?.message ?? "no count"}` });
  }

  if (count > perDay) {
    // Withdraw the rejected attempt so retries don't extend the lockout.
    await withdrawAttempt(admin, attempt.id);
    return reject(429, {
      code: "create_quota_exceeded",
      error: "You've looked at the most new places allowed today. Try again tomorrow.",
    });
  }

  return { ok: true };
}

/** Delete our own attempt row. A failure is logged and swallowed: the caller
 *  is already rejecting, and a stranded row only lengthens the window. */
async function withdrawAttempt(admin: SupabaseClient, attemptId: string): Promise<void> {
  const { error } = await admin.from("place_creation_attempts").delete().eq("id", attemptId);
  if (error) console.error("[preview_quota_rollback_failed]", attemptId, error.message);
}
