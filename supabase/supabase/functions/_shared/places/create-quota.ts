// Adding a place: the guest's month slot and the Add sheet's preview meter.
//
// There is no daily add limit (MESITA-6309, Pato, 2026-12-07): the key
// places_added_per_account_day is retired, and no door counts adds per day.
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
import { MONTH_SLOT_CALLER, monthStartMexicoCity } from "./consumer-create-verdict.ts";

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
// (giveBackMonthlySlot).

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
