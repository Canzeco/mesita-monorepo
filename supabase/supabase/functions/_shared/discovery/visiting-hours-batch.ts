// admin-visiting-hours-build · the Visiting hours backfill (MESITA-5448):
// ready places with no table, four at a time inside a 100-second budget.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { buildVisitingHours } from "./visiting-hours-build.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { readPlaces } from "../places/place-read.ts";

const BUDGET_MS = 100_000;
const CONCURRENCY = 4;

/** Build Visiting hours for up to `limit` ready places that have none. */
export async function buildMissingVisitingHours(
  admin: SupabaseClient,
  user: AuthedUser,
  limit: number,
): Promise<Response> {
  const { data, error } = await readPlaces(admin, "id")
    .eq("state", "active")
    .eq("content_state", "ready")
    .is("visiting_hours", null)
    .order("id")
    .limit(500);
  if (error) return json({ ok: false, error: error.message }, 500);
  const ids = (data ?? []).map((r) => String((r as { id: string }).id));
  const batch = ids.slice(0, limit);

  const started = Date.now();
  const built = { google: 0, model: 0 };
  let failed = 0;
  let none = 0;
  let tried = 0;
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    if (Date.now() - started > BUDGET_MS) break;
    const chunk = batch.slice(i, i + CONCURRENCY);
    const outcomes = await Promise.all(
      chunk.map((id) => buildVisitingHours(admin, id, { fetchGoogle: true, allowModel: true })),
    );
    tried += chunk.length;
    for (const o of outcomes) {
      if (o === "google" || o === "model") built[o]++;
      else if (o === "failed") failed++;
      else none++;
    }
  }
  const remaining = ids.length - tried;
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: "succeeded",
    placeId: null,
    actorUserId: user.id,
    source: "admin-visiting-hours-build",
    detail: { kind: "visiting_hours", built, failed, none, remaining },
  });
  return json({ ok: true, built, failed, none, remaining });
}
