// admin-visiting-hours-build · the Visiting hours backfill (MESITA-5448):
// ready places with no table, four at a time inside a 100-second budget.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { buildVisitingHours } from "./visiting-hours-build.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { writeVisitingHoursAttempts } from "../places/place-doc.ts";
import { readPlaces } from "../places/place-read.ts";

const BUDGET_MS = 100_000;
const CONCURRENCY = 4;

const READY = (q: ReturnType<typeof readPlaces>) =>
  q.eq("state", "active").eq("content_state", "ready").is("visiting_hours", null);

/** Resolves to null when `ms` pass first (a stuck chunk never holds the run). */
function raceBudget<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, ms));
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Build Visiting hours for up to `limit` ready places that have none, the
 * never-tried first. A place that builds no table is stamped
 * visiting_hours_attempted_at so the next run moves past it (MESITA-6180).
 */
export async function buildMissingVisitingHours(
  admin: SupabaseClient,
  user: AuthedUser,
  limit: number,
): Promise<Response> {
  const { data, error } = await READY(readPlaces(admin, "id"))
    .order("visiting_hours_attempted_at", { ascending: true, nullsFirst: true })
    .order("id")
    .limit(Math.max(0, limit));
  if (error) return json({ ok: false, error: error.message }, 500);
  const batch = (data ?? []).map((r) => String((r as { id: string }).id));

  const started = Date.now();
  const built = { google: 0, model: 0 };
  let failed = 0;
  let none = 0;
  const unbuilt: string[] = [];
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    const left = BUDGET_MS - (Date.now() - started);
    if (left <= 0) break;
    const chunk = batch.slice(i, i + CONCURRENCY);
    const outcomes = await raceBudget(
      Promise.all(chunk.map((id) => buildVisitingHours(admin, id, { fetchGoogle: true, allowModel: true }))),
      left,
    );
    if (!outcomes) break;
    outcomes.forEach((o, k) => {
      if (o === "google" || o === "model") built[o]++;
      else {
        if (o === "failed") failed++;
        else none++;
        unbuilt.push(chunk[k]);
      }
    });
  }
  const { error: stampError } = await writeVisitingHoursAttempts(admin, unbuilt, new Date().toISOString());
  if (stampError) console.error("[visiting-hours-batch] stamp", stampError.message);
  const { count, error: countError } = await READY(readPlaces(admin, "id", { count: "exact", head: true }));
  if (countError) console.error("[visiting-hours-batch] remaining", countError.message);
  const remaining = count ?? 0;
  const builtAny = built.google + built.model > 0;
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: failed > 0 && !builtAny ? "failed" : "succeeded",
    placeId: null,
    actorUserId: user.id,
    source: "admin-visiting-hours-build",
    detail: { kind: "visiting_hours", built, failed, none, remaining },
  });
  return json({ ok: true, built, failed, none, remaining });
}
