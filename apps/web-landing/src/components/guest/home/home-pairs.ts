// WHERE HOME'S YOUR PLACE · REFERRALS PAIR SITS (MESITA-6610, MESITA-6611;
// Pato 2026-12-10: "No abuses, no lo pongas tanto, pero sí ponlo"). The
// pair (`HomeBanner`) follows the 12th place, then every 24th after it
// (36, 60, …), and closes a finished list unless a pair already sits within
// its last 12 places; never two pairs closer than 12 places. Every lane
// (Nearby, Popular, Social) and both looks (phone, wide) count the same way.

/** Places before the first pair. */
export const PAIR_FIRST = 12;
/** Places between scheduled pairs after the first. */
export const PAIR_EVERY = 24;
/** The fewest places between two pairs. */
export const PAIR_GAP = 12;

/** The count of places a scheduled pair follows at or before `count`, or 0. */
function lastScheduled(count: number): number {
  if (count < PAIR_FIRST) return 0;
  return PAIR_FIRST + Math.floor((count - PAIR_FIRST) / PAIR_EVERY) * PAIR_EVERY;
}

/**
 * Whether the pair follows row `i` (0-based) of a list of `total` rows.
 * `complete` says no more rows will load: only then does the last row get
 * the closing pair.
 */
export function pairAfter(i: number, total: number, complete: boolean): boolean {
  const count = i + 1;
  if (count >= PAIR_FIRST && lastScheduled(count) === count) return true;
  if (!complete || count !== total) return false;
  const last = lastScheduled(count);
  return last === 0 || count - last >= PAIR_GAP;
}
