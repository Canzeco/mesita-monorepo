// Imported from the old guest web for Home on mesita.ai (MESITA-6436).
//
// HOME'S TWO QUESTIONS (MESITA-4454, Discovery ranking v2): Nearby and
// Popular each ask consumer-catalog-list their own `rankMode`. The Family
// mode is gone (MESITA-5181). React-free: lib/api/places.ts imports it and
// must stay server-safe.

/** The two questions Home asks (Nearby · Popular, MESITA-5176); a family
 *  narrows either. Family is gone (MESITA-5181). */
export type RankMode = "nearby" | "popular";

// ── The "Ad" mark (H4, M-d, M-7) ────────────────────────────────────────

/** The ad-slot ids a rank answered (M-d, DX-h): a two-lane answer
 *  (`lanes: true`) without a valid `adIds` is refused (no ads, an error
 *  logged); an older answer without one has none. */
export function readRankAdIds(data: { lanes?: unknown; adIds?: unknown }): {
  adIds: string[];
  refused: boolean;
} {
  const ok = Array.isArray(data.adIds) && data.adIds.every((id) => typeof id === "string");
  if (ok) return { adIds: [...new Set(data.adIds as string[])], refused: false };
  return { adIds: [], refused: data.lanes === true };
}
