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
// A place the verdict refuses (MESITA-5896: too few Google reviews, a
// category Mesita does not list, permanently closed; createMinimalPlace's
// 422s) adds nothing, so the free and Business doors give that add's own
// slot back (giveBackDailyAddSlot, by the add's ref): three refused tries
// never lock an account out for a day. The paid door takes its slot only for
// a fresh row, and a verdict there refunds through the payment's own path.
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
import { type LimitTake, limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { MONTH_SLOT_CALLER, monthStartMexicoCity } from "./consumer-create-verdict.ts";

export const PLACES_ADDED_LIMIT = "places_added_per_account_day" as const;

/** The refusal every add door answers past the daily limit. */
export const DAILY_ADD_REFUSAL = {
  code: "create_quota_exceeded",
  error: "You've reached the daily limit for adding new places. Try again tomorrow.",
} as const;

/** One slot of today's adds for this account (an auth user id). `ref`
 *  (MESITA-5896): the add's own id, so its slot can be given back alone. */
export async function takePlaceAddSlot(admin: SupabaseClient, accountId: string, ref?: string): Promise<LimitTake> {
  try {
    return await limitTake(admin, PLACES_ADDED_LIMIT, limitSubjectId(accountId), ref);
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

/** takePlaceAddSlot for the free and Business doors. `ref` is this add's
 *  own id (a fresh uuid each call): giveBackDailyAddSlot needs it. */
export async function consumeDailyAddSlot(
  admin: SupabaseClient,
  accountId: string,
  ref: string = crypto.randomUUID(),
): Promise<{ ok: true; ref: string } | { ok: false; refused: boolean; response: Response }> {
  const take = await takePlaceAddSlot(admin, accountId, ref);
  if (take.status === "allowed") return { ok: true, ref };
  return { ok: false, refused: take.status === "refused", response: addSlotRefusal(take) };
}

/** MESITA-5896: the slot of an add the verdict refused goes back (the add
 *  with `ref`, never another one). Never throws: a slot that could not be
 *  given back only errs toward fewer adds. */
export async function giveBackDailyAddSlot(admin: SupabaseClient, accountId: string, ref: string): Promise<void> {
  try {
    const back = await limitGiveBack(admin, PLACES_ADDED_LIMIT, limitSubjectId(accountId), ref);
    if (!back.ok) console.error("[create_quota]", JSON.stringify({ outcome: "give_back_failed", error: back.error }));
  } catch (err) {
    console.error("[create_quota]", JSON.stringify({ outcome: "give_back_failed", error: err instanceof Error ? err.message : String(err) }));
  }
}

// ── The guest's month slot (MESITA-6182) ─────────────────────────────────
//
// The guest's free adds per calendar month (Configurations › Creation ›
// `enrichConsumerCreatesPerMonth`) are reserved before anything is spent, the
// way the preview meter reserves: insert a place_creation_attempts row for
// the add, count the month's rows, and refuse (withdrawing the row) when the
// count passes the limit. A burst of parallel adds sees itself, so two taps
// cannot both pass the last slot, and the count never waits on a ledger line
// written after the answer. The row stays for an add that happened; a place
// the add did not make (the verdict, a failure, a lost race) gives it back
// (giveBackMonthlySlot), like the daily slot.

export type MonthSlot = { ok: true; id: number } | { ok: false; limited: boolean; error: string };

export async function takeMonthlyAddSlot(admin: SupabaseClient, consumerId: string, googlePlaceId: string, limit: number): Promise<MonthSlot> {
  const { data: attempt, error: insErr } = await admin
    .from("place_creation_attempts")
    .insert({ consumer_id: consumerId, google_place_id: googlePlaceId, caller: MONTH_SLOT_CALLER })
    .select("id")
    .single();
  if (insErr || !attempt) return { ok: false, limited: false, error: `month_slot: ${insErr?.message ?? "no row"}` };
  const id = (attempt as { id: number }).id;
  const { count, error: cntErr } = await admin
    .from("place_creation_attempts")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", consumerId)
    .eq("caller", MONTH_SLOT_CALLER)
    .gte("created_at", monthStartMexicoCity());
  if (cntErr || count === null) {
    await giveBackMonthlySlot(admin, id);
    return { ok: false, limited: false, error: `month_slot: ${cntErr?.message ?? "no count"}` };
  }
  if (count > limit) {
    await giveBackMonthlySlot(admin, id);
    return { ok: false, limited: true, error: "monthly_limit" };
  }
  return { ok: true, id };
}

/** Never throws: a row that stays only errs toward fewer adds. */
export async function giveBackMonthlySlot(admin: SupabaseClient, id: number): Promise<void> {
  try {
    const { error } = await admin.from("place_creation_attempts").delete().eq("id", id);
    if (error) console.error("[create_quota]", JSON.stringify({ outcome: "month_give_back_failed", error: error.message }));
  } catch (err) {
    console.error("[create_quota]", JSON.stringify({ outcome: "month_give_back_failed", error: err instanceof Error ? err.message : String(err) }));
  }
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
