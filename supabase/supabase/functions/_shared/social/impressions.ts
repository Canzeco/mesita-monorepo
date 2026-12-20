// What one batch of impressions may hold (MESITA-7470).

import { isMesitaPlaceId } from "./place-activity.ts";

/** Where a card was seen; place_impressions_source's list. */
const IMPRESSION_SOURCES = ["home", "search", "memo", "social"] as const;
export type ImpressionSource = (typeof IMPRESSION_SOURCES)[number];

/** More than a screen shows in one batch's 10 seconds. */
const MAX_PLACES = 50;

/** The batch a body asks for, each place once, or null when it holds none. */
export function impressionBatch(body: Record<string, unknown>): { source: ImpressionSource; placeIds: string[] } | null {
  const source = IMPRESSION_SOURCES.find((s) => s === body.source);
  if (!source || !Array.isArray(body.place_ids)) return null;
  const ids = body.place_ids.filter((id): id is string => isMesitaPlaceId(id)).map((id) => id.toLowerCase());
  const placeIds = [...new Set(ids)].slice(0, MAX_PLACES);
  return placeIds.length > 0 ? { source, placeIds } : null;
}
