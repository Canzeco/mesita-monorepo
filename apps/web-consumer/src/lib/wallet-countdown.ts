// When a pending Wallet entry turns Available (MESITA-3549): the moment is
// the server's `available_at`; this holds the re-read timing around it.

/** The soonest moment among these that is still ahead, for one re-read. */
export function nextAvailableMs(availableAts: Array<string | null | undefined>, nowMs: number): number | null {
  let next: number | null = null;
  for (const a of availableAts) {
    const t = a ? Date.parse(a) : NaN;
    if (Number.isFinite(t) && t > nowMs && (next === null || t < next)) next = t;
  }
  return next;
}

/** Extra re-reads while a row reads "Available soon" (MESITA-3750): at most
 *  this many per stuck moment, one per 30 s tick, then the page waits for the
 *  next visit. A failed or slow read never loops. */
export const MAX_STUCK_REREADS = 3;

export function shouldReread(attempts: number): boolean {
  return attempts < MAX_STUCK_REREADS;
}
