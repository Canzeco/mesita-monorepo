import type { HistoryEvent } from "./api";

export type HistoryTile = { placeId: string; placeName: string; photo: string | null; at: string };

/** A card the fill page named, or found unlisted (null), keyed by place id. */
export type FilledCards = Map<string, { placeName: string; photo: string | null } | null>;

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

/** The tab's tiles, and the next page's ids (MESITA-5389, matching web's
 *  HistoryList): a tile needs its place's card, which the first page may not
 *  have sent (`placeName: null`) or the guest may have asked for since
 *  (`filled`). Tiles run in order up to the first place whose card has not
 *  been asked for, so a page never lands above a gap; a place `filled`
 *  marked unlisted (null) is skipped, never shown. */
export function historyPage(
  entries: HistoryEvent[],
  filled: FilledCards,
  batch: number,
): { tiles: HistoryTile[]; nextIds: string[] } {
  const tiles: HistoryTile[] = [];
  let reached = 0;
  for (const entry of entries) {
    const card = entry.placeName != null ? { placeName: entry.placeName, photo: entry.photo } : filled.get(entry.placeId);
    if (card === undefined) break;
    if (card) tiles.push({ placeId: entry.placeId, placeName: card.placeName, photo: card.photo, at: entry.at });
    reached += 1;
  }
  const nextIds = entries
    .slice(reached)
    .filter((e) => e.placeName == null && !filled.has(e.placeId))
    .slice(0, batch)
    .map((e) => e.placeId);
  return { tiles, nextIds };
}
