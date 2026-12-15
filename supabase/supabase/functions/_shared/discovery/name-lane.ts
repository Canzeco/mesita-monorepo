// THE NAME PIPELINE'S LANE ROW (MESITA-7037, split out of name-pipeline.ts):
// the row both Google queries produce, its dedupe keys, the Deep merge, the
// Fast cap and the guest bar's Popularity order. Pure: no I/O.

import { clearsPopularityFloor } from "./pipeline-signals.ts";

/** Word's two entities: a place, or a region/city from Autocomplete. */
export type LaneKind = "place" | "location";

/** The two states a lane row carries: Google-only, or on Mesita. */
type PredictionState = "not_in_mesita" | "web_listed";

export type LaneItem = {
  placeId: string;
  mainText: string;
  secondaryText: string;
  state: PredictionState;
  /** Server's answer: did we write a profile for this place? */
  enriched?: boolean;
  /** Premier (MESITA-2925): the row's paid tier, `places.boost_tier`
   *  (0 · 1 · 2 = none · Premier · Max, old Max days only; premierFactorOf
   *  gives the factor); 1 or more is Premier. Absent
   *  on a Google-only row (0 on the wire). */
  premierTier?: number;
  /**
   * Absent = "place". Only Autocomplete rows are classified; the Text and
   * Mesita lanes are places by construction. A Location never carries
   * enrichment, mesitaId, or coordinates — those arrive on selection.
   */
  kind?: LaneKind;
  /** Most specific Google type on a Location row (e.g. "locality"). */
  locationType?: string;
  mesitaId?: string;
  mesitaSlug?: string;
  lat?: number | null;
  lng?: number | null;
  /** Discovery > General inputs. Never sent to the client. */
  businessStatus?: string | null;
  reviewCount?: number | null;
  /** Google stars, beside `reviewCount`: the guest bar's Popularity order
   *  reads both (MESITA-2724). Never sent to the client. */
  rating?: number | null;
  /** Google-only rows: the Google-only card (`googleStub`), from Text Search
   *  (MESITA-2325) or an Autocomplete row's Details call (MESITA-2678). Sent
   *  only while the row is not on Mesita. */
  card?: Record<string, unknown>;
  /** Mesita rows: the place's own catalog card (MESITA-2678), the one the
   *  wire sends for a Mesita row instead of any Google card. */
  mesitaCard?: Record<string, unknown>;
  // No `underFloor` mark (MESITA-3086): the Area never hides a place under
  // the floor, so a pick of one is card ONE like any other.
};

export function laneDedupeKeys(item: {
  placeId?: string | null;
  mesitaId?: string | null;
  mainText?: string;
  secondaryText?: string;
}): string[] {
  const keys: string[] = [];
  const gid = item.placeId?.trim();
  const mid = item.mesitaId?.trim();
  if (gid) keys.push(`g:${gid}`);
  if (mid) keys.push(`m:${mid}`);
  if (keys.length === 0) {
    keys.push(
      `n:${(item.mainText ?? "").trim().toLowerCase()}|${
        (item.secondaryText ?? "").trim().toLowerCase()
      }`,
    );
  }
  return keys;
}

type NameDeepQueries = {
  autocomplete: LaneItem[];
  text: LaneItem[];
};

/**
 * Concatenate query arrays. Overlaps drop. Earlier query keeps the slot.
 * Name Deep order: Autocomplete → Text.
 */
function concatQueryLanes(lanes: LaneItem[][]): LaneItem[] {
  const byKey = new Map<string, LaneItem>();
  const order: LaneItem[] = [];

  const seen = (item: LaneItem): boolean => {
    for (const key of laneDedupeKeys(item)) {
      if (byKey.has(key)) return true;
    }
    return false;
  };

  for (const items of lanes) {
    for (const raw of items) {
      if (!raw.placeId && !raw.mesitaId) continue;
      if (seen(raw)) continue;
      const item: LaneItem = { ...raw };
      order.push(item);
      for (const key of laneDedupeKeys(item)) byKey.set(key, item);
    }
  }
  return order;
}

export function mergeNameDeepQueries(queries: NameDeepQueries): LaneItem[] {
  return concatQueryLanes([
    queries.autocomplete,
    queries.text,
  ]);
}

/** Fast Search: Autocomplete order, unique places, cap. */
export function takeFastLane(items: LaneItem[], cap: number): LaneItem[] {
  const byKey = new Map<string, LaneItem>();
  const order: LaneItem[] = [];
  for (const raw of items) {
    if (!raw.placeId && !raw.mesitaId) continue;
    if (order.length >= cap) break;
    let hit = false;
    for (const key of laneDedupeKeys(raw)) {
      if (byKey.has(key)) {
        hit = true;
        break;
      }
    }
    if (hit) continue;
    const item: LaneItem = { ...raw };
    order.push(item);
    for (const key of laneDedupeKeys(item)) byKey.set(key, item);
  }
  return order;
}

/**
 * The guest bar's Popularity order (MESITA-2724): a stable partition. A
 * Google-only place row whose Popularity, (1 + reviews × stars)^root
 * (MESITA-3083), is under the floor moves after every other row; Mesita rows, Locations and Google
 * rows that clear the floor keep their order in front. Nothing is removed. A
 * floor of 0 or less returns the list unchanged. `unknown` counts demoted rows
 * with no rating or no review count (they read Popularity 0). The floor is
 * the Name box's `name.popularityFloor` (MESITA-3086), read at the Catalog
 * root. Demoted rows carry no mark: the `underFloor` card rule (MESITA-2849)
 * retired with the Area floor.
 */
export function demoteGoogleUnderFloor(
  items: readonly LaneItem[],
  floor: number,
  root?: number,
): { items: LaneItem[]; demoted: number; unknown: number } {
  if (!(floor > 0)) return { items: [...items], demoted: 0, unknown: 0 };
  const front: LaneItem[] = [];
  const back: LaneItem[] = [];
  let unknown = 0;
  for (const item of items) {
    const isGooglePlace = item.kind !== "location" && item.state === "not_in_mesita";
    if (isGooglePlace && !clearsPopularityFloor(item, floor, root)) {
      back.push(item);
      if (typeof item.rating !== "number" || typeof item.reviewCount !== "number") unknown++;
    } else {
      front.push(item);
    }
  }
  return { items: [...front, ...back], demoted: back.length, unknown };
}
