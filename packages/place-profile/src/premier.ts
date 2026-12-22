// MESITA PREMIER (was Official: Pato, MESITA-2925, "Use the word Official. Kill Select
// and Boosted"; Premier since MESITA-2948). A
// place is Premier while guests back it with a paid tier,
// `places.boost_tier` 1 · 2, the plans Pro · Max (10X retired, MESITA-3041). The operator's
// Selected mark is gone; nothing else makes a place Premier.
//
// No multiplier reaches a reader (MESITA-6389, Pato 2026-12-08): guests see a
// Premier place tagged "Premier"; owners read Pro "shows up higher" and Max
// "shows up highest". The ranking's multipliers stay internal.

import { capabilityOn, type Capabilities } from "./capabilities";

/** The plan behind each `boost_tier`. */
export const PREMIER_LEVELS: Readonly<Record<1 | 2, string>> = {
  // MESITA-6696: Premier is one plan; 2 (Max) is only old days running out.
  1: "Premier",
  2: "Max",
};

/** The place's Premier tier, 0 when it is not Premier. An absent or odd
 *  `boost_tier` reads as 0: understating beats promising a mark that is not
 *  there. With the Premier capability off (MESITA-7700) every place reads 0:
 *  no mark, no pill, no word. */
export function premierTier(place: { boost_tier?: number | null; capabilities?: Partial<Capabilities> | null }): 0 | 1 | 2 {
  if (!capabilityOn(place, "premier")) return 0;
  const t = place.boost_tier;
  return t === 1 || t === 2 ? t : 0;
}

export function isPremierPlace(place: { boost_tier?: number | null; capabilities?: Partial<Capabilities> | null }): boolean {
  return premierTier(place) > 0;
}

/** The plan's full name: Premier (MESITA-6696); Premier Max only on old Max days. */
export const PREMIER_PLANS: Readonly<Record<1 | 2, string>> = {
  1: "Premier",
  2: "Premier Max",
};

/** "Premier Max", or null when the place is not Premier. */
export function premierLabel(tier: number | null | undefined): string | null {
  return tier === 1 || tier === 2 ? PREMIER_PLANS[tier] : null;
}

/** The small label a guest reads on a Premier place (MESITA-6389, "Promoted"
 *  until Pato, 2026-12-17, MESITA-7229). A product name, the same in every
 *  language. It is a paid placement, and the Terms say so. */
export const PREMIER_TAG = "Premier";
