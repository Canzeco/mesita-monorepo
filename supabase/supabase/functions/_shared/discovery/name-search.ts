// THE NAME PIPELINE'S TWO SEARCHES (MESITA-7037, split out of
// name-pipeline.ts): Fast (Autocomplete alone) and Deep (Autocomplete plus
// Text Search, each capped, then merged), with the stamp against Mesita's
// catalog and Deep's outage rule.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { GeneralConfig } from "./discovery-config.ts";
import type { MapConfig } from "./discovery-map-config.ts";
import type { NameConfig } from "./discovery-name-config.ts";
import type { GoogleHit } from "../places/google-listing.ts";
import {
  attachMesitaCards,
  fetchAutocomplete,
  fetchTextSearch,
  stampGoogleAgainstCatalog,
} from "./name-pipeline-google.ts";
import { type LaneItem, mergeNameDeepQueries, takeFastLane } from "./name-lane.ts";

export async function runFastSearch(
  admin: SupabaseClient,
  apiKey: string,
  map: MapConfig,
  name: NameConfig,
  general: GeneralConfig,
  input: string,
  sessionToken: string,
  origin: { lat: number; lng: number } | null,
  locations: boolean,
): Promise<LaneItem[] | { errorEnvelope: Record<string, unknown> }> {
  const cap = Math.min(name.fast.count, name.fast.googleCount);
  if (cap <= 0) {
    return [];
  }
  const gate = map;
  const googleAuto = await fetchAutocomplete(
    input,
    sessionToken,
    apiKey,
    origin,
  );
  if (googleAuto.errorEnvelope) return { errorEnvelope: googleAuto.errorEnvelope };
  const stamped = await stampAutocompleteLane(
    keepWantedKinds(googleAuto.predictions, locations),
    admin,
    apiKey,
    gate,
    general,
    locations,
    { cap },
  );
  return takeFastLane(stamped, cap);
}

/** Callers that answer with Places alone drop Location rows pre-stamp. */
function keepWantedKinds(items: LaneItem[], locations: boolean): LaneItem[] {
  return locations ? items : items.filter((row) => row.kind !== "location");
}

/**
 * Locations skip the place machinery whole: no catalog resolve, no
 * Details call, no Map or General gate — those ask questions about a
 * business, and a city has none of the answers. Survivors return in
 * Autocomplete order with Location rows holding their slots.
 */
export function weaveStampedAutocomplete(
  original: LaneItem[],
  stampedPlaces: LaneItem[],
): LaneItem[] {
  const byId = new Map<string, LaneItem>();
  for (const p of stampedPlaces) byId.set(p.placeId, p);
  const out: LaneItem[] = [];
  for (const row of original) {
    if (row.kind === "location") {
      out.push(row);
      continue;
    }
    const stamped = byId.get(row.placeId);
    if (stamped) out.push(stamped);
  }
  return out;
}

async function stampAutocompleteLane(
  items: LaneItem[],
  admin: SupabaseClient,
  apiKey: string,
  gate: MapConfig,
  general: GeneralConfig,
  locations: boolean,
  budget: { cap: number; known?: Map<string, GoogleHit> },
): Promise<LaneItem[]> {
  const places = items.filter((row) => row.kind !== "location");
  const stamped = await stampGoogleAgainstCatalog(
    places,
    admin,
    apiKey,
    gate,
    general,
    { locations, detailsCap: budget.cap, known: budget.known },
  );
  return weaveStampedAutocomplete(items, stamped);
}

function takeLane(items: LaneItem[], cap: number): LaneItem[] {
  if (cap <= 0) return [];
  return items.slice(0, cap);
}

/** Which Deep modules fire: a cap of 0 skips that Google module. The family
 *  switches play no part (MESITA-2767). */
export function deepModuleFlags(args: {
  autoCount: number;
  googleCount: number;
}): { wantAuto: boolean; wantText: boolean } {
  return {
    wantAuto: args.autoCount > 0,
    wantText: args.googleCount > 0,
  };
}

/** Deep mode's outage rule (MESITA-2894): the envelope to answer when every
 *  Google query that ran failed, else null. One failed query keeps the
 *  other's list; no query run (both caps 0) is an empty list, not an outage.
 *  Autocomplete's envelope wins a tie: it carries Google's own status. */
export function deepOutage(args: {
  auto?: Record<string, unknown>;
  text?: Record<string, unknown>;
  wantAuto: boolean;
  wantText: boolean;
}): Record<string, unknown> | null {
  if (!args.wantAuto && !args.wantText) return null;
  if (args.wantAuto && !args.auto) return null;
  if (args.wantText && !args.text) return null;
  return args.auto ?? args.text ?? null;
}

export async function runDeepSearch(
  admin: SupabaseClient,
  apiKey: string,
  map: MapConfig,
  name: NameConfig,
  general: GeneralConfig,
  input: string,
  sessionToken: string,
  origin: { lat: number; lng: number } | null,
  locations: boolean,
): Promise<LaneItem[] | { errorEnvelope: Record<string, unknown> }> {
  const deep = name.deep;
  const gate = map;
  const { wantAuto, wantText } = deepModuleFlags({
    autoCount: deep.autoCount,
    googleCount: deep.googleCount,
  });

  // Every listing Text Search returned, kept or gated out: already paid
  // for, so an Autocomplete row with the same Place ID needs no Details.
  const textListings = new Map<string, GoogleHit>();
  const [googleAuto, googleText] = await Promise.all([
    wantAuto
      ? fetchAutocomplete(input, sessionToken, apiKey, origin)
      : Promise.resolve<Awaited<ReturnType<typeof fetchAutocomplete>>>({ predictions: [] }),
    wantText
      ? fetchTextSearch(
        input,
        apiKey,
        gate,
        origin,
        deep.googleCount,
        locations,
        textListings,
      )
      : Promise.resolve<Awaited<ReturnType<typeof fetchTextSearch>>>({ items: [] }),
  ]);

  // A Google failure is not an empty result (MESITA-2894): when every query
  // that ran failed, the bar answers the envelope (502) like fast mode, so a
  // guest reads "Search is unavailable", never "No matches found".
  const outage = deepOutage({
    auto: wantAuto ? googleAuto.errorEnvelope : undefined,
    text: wantText ? googleText.errorEnvelope : undefined,
    wantAuto,
    wantText,
  });
  if (outage) return { errorEnvelope: outage };
  const autoPreds = googleAuto.errorEnvelope ? [] : googleAuto.predictions;

  // Deep keeps Location rows from its Autocomplete query only: Text Search
  // returns Places even for "Ciudad de México".
  const [stampedAuto, stampedText] = await Promise.all([
    stampAutocompleteLane(
      keepWantedKinds(autoPreds, locations),
      admin,
      apiKey,
      gate,
      general,
      locations,
      { cap: deep.autoCount, known: textListings },
    ),
    stampGoogleAgainstCatalog(
      googleText.items,
      admin,
      apiKey,
      gate,
      general,
      { alreadyHasSignals: true },
    ),
  ]);

  return await attachMesitaCards(
    admin,
    mergeNameDeepQueries({
      autocomplete: takeLane(stampedAuto, deep.autoCount),
      text: takeLane(stampedText, deep.googleCount),
    }),
  );
}
