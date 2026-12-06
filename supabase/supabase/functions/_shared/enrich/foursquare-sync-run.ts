// The Foursquare backfill, for internal-foursquare-sync: one place
// with its trace, or a keyset batch through syncFoursquare (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type FoursquareTrace, syncFoursquare } from "./foursquare-places.ts";
import { readPlaces } from "../places/place-read.ts";

const PARALLEL = 4;

export type FoursquareSyncInput =
  | { kind: "one"; placeId: string; dryRun: boolean }
  | { kind: "batch"; after: unknown; limit: number; linked: boolean };

export async function runFoursquareSync(
  ctx: { admin: SupabaseClient; callerName: string },
  input: FoursquareSyncInput,
): Promise<Response> {
  const { admin, callerName } = ctx;
  if (input.kind === "one") {
    const placeId = input.placeId;
    const trace: FoursquareTrace = { queries: [], candidates: [], picked: null };
    const result = await syncFoursquare(admin, placeId, { trace, dryRun: input.dryRun });
    console.log(JSON.stringify({ fn: "internal-foursquare-sync", event: "one", callerName, placeId, ...result }));
    return json({ ok: true, placeId, dryRun: input.dryRun, ...result, trace });
  }
  const { after, limit, linked } = input;

  let q = readPlaces(admin, "id", { raw: true }).order("id", { ascending: true }).limit(limit);
  if (after !== null) q = q.gt("id", after as string);
  if (!linked) q = q.is("foursquare_place_id", null).is("foursquare_url", null);
  const { data, error } = await q;
  if (error) {
    console.error(JSON.stringify({ fn: "internal-foursquare-sync", event: "read_failed", message: error.message }));
    return json({ ok: false, code: "read_failed", error: "place read failed" }, 502);
  }
  const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
  // A batch never dry-runs, so would_save stays 0; the key keeps counts typed.
  const counts = { saved: 0, unmatched: 0, preserved: 0, skipped: 0, would_save: 0 };
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const results = await Promise.all(ids.slice(i, i + PARALLEL).map((id) => syncFoursquare(admin, id)));
    for (const r of results) counts[r.status]++;
  }
  const next = ids.length > 0 ? ids[ids.length - 1] : null;
  const done = ids.length < limit;
  console.log(JSON.stringify({
    fn: "internal-foursquare-sync",
    event: "batch",
    callerName,
    after,
    linked,
    asked: ids.length,
    ...counts,
    done,
  }));
  return json({ ok: true, done, next, asked: ids.length, ...counts });
}
