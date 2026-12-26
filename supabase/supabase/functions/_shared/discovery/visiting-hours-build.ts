// Building one place's Visiting hours (MESITA-5287). Deep Update
// (reviews-update.ts) and the admin backfill (admin-visiting-hours-build)
// call buildVisitingHours; the pure conversions live in visiting-hours.ts.
//
//   google      the Popular Times Deep Update's own review scrape returned
//               (or, in the backfill, one Apify run with no reviews and no
//               images), when Google has them
//   model       one Enricher-model call on the place's own data per run,
//               when Google has none, the stored table is not Google's, and
//               `allowModel`
//
// Pato (2026-11-30) asked for the model estimate; it reverses MESITA-2420's
// "no model-guessed popular times", and the table always names its source.
// A failure keeps the stored table and never throws.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { gatherGoogleMaps } from "../enrich/enrich-google.ts";
import { openaiChat } from "../enrich/enrich-config.ts";
import { loadModelsConfig } from "../core/models-config.ts";
import { writePlace } from "../places/place-doc.ts";
import {
  parseVisitingHours,
  sharesFromGoogle,
  sharesFromModel,
  shouldReplace,
  type VisitingShare,
  type VisitingSource,
  visitingTable,
} from "./visiting-hours.ts";
import { readPlaces } from "../places/place-read.ts";

type VisitingBuildOutcome = VisitingSource | "kept" | "none" | "failed";

const PLACE_COLUMNS =
  "id, google_place_id, name, category, family_keys, description, city, price_level, hours, visiting_hours";

const MODEL_PROMPT = `You estimate WHEN guests visit one restaurant or place in Mexico, hour by hour, across a normal week.
Answer with one JSON object and nothing else: {"monday":[24 integers],"tuesday":[...],"wednesday":[...],"thursday":[...],"friday":[...],"saturday":[...],"sunday":[...]}.
Each array has exactly 24 integers from 0 to 100, one per hour of local time on that calendar day, starting at 00:00 (index 13 is 13:00–14:00; a club's 01:00 on Saturday morning is saturday[1]).
The numbers are RELATIVE busyness within this place's own week: 100 at its busiest hour, 0 when nobody comes or it is closed.
Use what the place is (food, drinks, breakfast, nightlife) and its opening hours. Local habits: breakfast 8–11, comida 14–17, cena 20–23; tacos al pastor and bars peak at night.`;

/** One model estimate from the place's own profile (no reviews: Pato,
 *  2026-11-30, "reading the reviews is just too much"), or null on any failure (no key, HTTP error, bad JSON,
 *  wrong shape, all zero). */
export async function modelShares(admin: SupabaseClient, place: Record<string, unknown>): Promise<VisitingShare | null> {
  const key = Deno.env.get("OPENAI_KEY")?.trim();
  if (!key) return null;
  const { enricherModel } = await loadModelsConfig(admin);
  const facts = {
    name: place.name ?? null,
    category: place.category ?? null,
    families: place.family_keys ?? [],
    city: place.city ?? null,
    price_level: place.price_level ?? null,
    opening_hours: place.hours ?? null,
    description: typeof place.description === "string" ? place.description.slice(0, 2000) : null,
  };
  const res = await openaiChat({
    key,
    model: enricherModel,
    json: true,
    maxTokens: 2000,
    messages: [
      { role: "system", content: MODEL_PROMPT },
      { role: "user", content: JSON.stringify(facts) },
    ],
  });
  if (!res.ok) return null;
  return sharesFromModel(res.parsed);
}

/**
 * Build and store one place's table. `popularTimes` is Google's histogram when
 * the caller already has it (Deep Update); `fetchGoogle` runs one cheap Apify
 * call (the backfill). The best source that answers wins; a lower source never
 * replaces a higher one; the model estimate is refreshed on each run.
 */
export async function buildVisitingHours(
  admin: SupabaseClient,
  placeId: string,
  opts: { popularTimes?: unknown; fetchGoogle?: boolean; allowModel: boolean },
): Promise<VisitingBuildOutcome> {
  try {
    const { data, error } = await readPlaces(admin, PLACE_COLUMNS, { raw: true }).eq("id", placeId).maybeSingle();
    if (error || !data) return "failed";
    const place = data as Record<string, unknown>;
    const stored = parseVisitingHours(place.visiting_hours);

    let histogram = opts.popularTimes;
    if (histogram === undefined && opts.fetchGoogle) {
      const apifyKey = Deno.env.get("APIFY_KEY")?.trim() ?? "";
      const gid = typeof place.google_place_id === "string" ? place.google_place_id : "";
      if (apifyKey && gid) {
        const g = await gatherGoogleMaps({ apifyKey, placeId: gid, gatherGoogleImages: 0, maxReviews: 0 });
        histogram = g.popularTimes;
      }
    }

    let source: VisitingSource | null = null;
    let share: VisitingShare | null = sharesFromGoogle(histogram);
    if (share) source = "google";
    // The model answers when Google does not, on every run (Pato,
    // 2026-11-30: "once per deep update"); it never replaces a Google table.
    if (!share && (!stored || stored.source === "model") && opts.allowModel) {
      // One retry on a failed or malformed answer (MESITA-5376): the even
      // split is the last resort, not the LLM's first miss.
      share = (await modelShares(admin, place)) ?? (await modelShares(admin, place));
      if (share) source = "model";
    }
    if (!share || !source) return stored ? "kept" : "none";
    if (!shouldReplace(stored, source)) return "kept";

    const written = await writePlace(admin, {
      mode: "update",
      id: placeId,
      patch: { visiting_hours: visitingTable(source, share) },
    });
    return written.ok ? source : "failed";
  } catch (err) {
    console.error("[visiting-hours] build", placeId, errorMessage(err));
    return "failed";
  }
}
