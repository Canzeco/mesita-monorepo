// admin-web-get-activity-summary · Activity › Logs' Recent activity
// (MESITA-5448): guest opens and operator verbs, merged newest first.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type AdminOperatorEventRow, mergeActivityFeed } from "../places/admin-operator-events.ts";

const FEED_CAP = 50;

/** The feed over the last `windowDays` days. */
export async function readRecentActivity(
  admin: SupabaseClient,
  windowDays: number,
): Promise<Response> {
  const since = new Date(Date.now() - windowDays * 86_400_000).toISOString();

  const [feedOpensRes, feedOpsRes] = await Promise.all([
    admin
      .from("place_open_events")
      .select("id, created_at, outcome, google_place_id, place_id")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(FEED_CAP),
    admin
      .from("admin_operator_events")
      .select("id, verb, outcome, place_id, source, detail, created_at")
      .gte("created_at", since)
      // A families re-pick writes one undo row per place (MESITA-4238); a run
      // of hundreds would bury every other operator verb in Recent activity.
      .not("source", "like", "repick-families%")
      .order("created_at", { ascending: false })
      .limit(FEED_CAP),
  ]);

  if (feedOpensRes.error) {
    console.error("[admin-web-get-activity-summary] opens:", feedOpensRes.error.message);
    return json({ ok: false, error: feedOpensRes.error.message }, 502);
  }
  if (feedOpsRes.error) {
    console.error("[admin-web-get-activity-summary] operator:", feedOpsRes.error.message);
    return json({ ok: false, error: feedOpsRes.error.message }, 502);
  }

  const recentFeed = mergeActivityFeed(
    (feedOpensRes.data ?? []) as Array<{
      id: number;
      created_at: string;
      outcome: string;
      google_place_id: string;
      place_id: string | null;
    }>,
    (feedOpsRes.data ?? []) as AdminOperatorEventRow[],
    FEED_CAP,
  );

  return json({ ok: true, windowDays, recentFeed });
}
