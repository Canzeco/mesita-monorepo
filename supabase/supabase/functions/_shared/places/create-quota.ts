// Adding a place: the Add sheet's preview meter.
//
// No door counts adds (Pato, 2026-12-07): the daily limit
// places_added_per_account_day (MESITA-6309) and the free add's monthly cap
// enrichConsumerCreatesPerMonth (MESITA-6315) are retired.
//
// THE PREVIEW METER. The Add sheet's preview (consumer-places-suggest) is one
// Google Details call before any add, so a signed-in guest's previews are
// metered here over public.place_creation_attempts: a rolling 24 h window,
// Settings › Places › Creation › "Guest previews per day"
// (`enrichConsumerCreatesPerDay`). It counts previews, not adds.
// Insert-then-count makes a burst see itself; a refused attempt deletes its
// own row so retries don't extend the lockout.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";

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
