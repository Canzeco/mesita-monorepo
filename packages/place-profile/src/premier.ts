// MESITA PREMIER (was Official: Pato, MESITA-2925, "Use the word Official. Kill Select
// and Boosted"; Premier since MESITA-2948). A
// place is Premier while guests back it with a paid year,
// `places.boost_tier` 1 (one plan, MESITA-6696). The operator's
// Selected mark is gone; nothing else makes a place Premier.
//
// No multiplier reaches a reader (MESITA-6389, Pato 2026-12-08): guests see a
// Premier place tagged "Premier"; owners read that it "shows up higher". The
// ranking's multiplier stays internal.

/** The place's Premier tier, 0 when it is not Premier. An absent or odd
 *  `boost_tier` reads as 0: understating beats promising a mark that is not
 *  there. */
export function premierTier(place: { boost_tier?: number | null }): 0 | 1 {
  return place.boost_tier === 1 ? 1 : 0;
}

export function isPremierPlace(place: { boost_tier?: number | null }): boolean {
  return premierTier(place) > 0;
}

/** The small label a guest reads on a Premier place (MESITA-6389, "Promoted"
 *  until Pato, 2026-12-17, MESITA-7229). A product name, the same in every
 *  language. It is a paid placement, and the Terms say so. */
export const PREMIER_TAG = "Premier";
