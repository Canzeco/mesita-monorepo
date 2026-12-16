import type { CatalogPlace } from "@/features/discovery";

import type { HistoryEvent } from "./api";

/** A card the fill page named, or found unlisted (null), keyed by place id. */
export type FilledCards = Map<string, CatalogPlace | null>;

/** One entry per place for the tab, newest first (MESITA-2854, MESITA-2951):
 *  only that tab's verb, the server's list is newest first already, so the
 *  first event of a place sets its slot. */
export function historyEntries(items: HistoryEvent[], tab: "viewed" | "saved"): HistoryEvent[] {
  const seen = new Set<string>();
  const entries: HistoryEvent[] = [];
  for (const item of items) {
    if (item.kind !== tab || seen.has(item.placeId)) continue;
    seen.add(item.placeId);
    entries.push(item);
  }
  return entries;
}

/** The tab's places, and the next page's ids (MESITA-5389, matching web's
 *  HistoryList): a row needs its place's card, which the first page may not
 *  have sent (`place: null`) or the guest may have asked for since
 *  (`filled`). Rows run in order up to the first place whose card has not
 *  been asked for, so a page never lands above a gap; a place `filled`
 *  marked unlisted (null) is skipped, never shown. */
export function historyPage(
  entries: HistoryEvent[],
  filled: FilledCards,
  batch: number,
): { places: CatalogPlace[]; nextIds: string[] } {
  const places: CatalogPlace[] = [];
  let reached = 0;
  for (const entry of entries) {
    const card = entry.place ?? filled.get(entry.placeId);
    if (card === undefined) break;
    if (card) places.push(card);
    reached += 1;
  }
  const nextIds = entries
    .slice(reached)
    .filter((e) => e.place == null && !filled.has(e.placeId))
    .slice(0, batch)
    .map((e) => e.placeId);
  return { places, nextIds };
}
