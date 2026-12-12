// READS IN ORDER (MESITA-6785): Pay Bill reads by a timer, a topic, a tap and
// the app coming back, so two can be out at once. Each is numbered when it
// starts; one older than the last applied is dropped. A cleared bill starts a
// new series, and Paid is final.

import type { GuestBill } from "./visit";

export type ReadTicket = { series: number; n: number; startedAt: number };

export function readOrder() {
  let series = 0;
  let n = 0;
  let applied = 0;
  let paid = false;
  return {
    start(now: number = Date.now()): ReadTicket {
      n += 1;
      return { series, n, startedAt: now };
    },
    /** Whether this read is the newest one, and takes its place. */
    take(read: ReadTicket, bill: Pick<GuestBill, "state"> | null): boolean {
      if (read.series !== series || read.n <= applied) return false;
      if (paid && bill?.state !== "paid") return false;
      applied = read.n;
      if (bill?.state === "paid") paid = true;
      return true;
    },
    /** Still the same bill's series, newest or not. */
    current(read: ReadTicket): boolean {
      return read.series === series;
    },
    /** A failed read counts only while nothing newer was applied. */
    missed(read: ReadTicket): boolean {
      return read.series === series && read.n > applied;
    },
    /** The bill on screen was dropped: nothing read before now applies. */
    clear(): void {
      series += 1;
      applied = 0;
      paid = false;
    },
  };
}

/** How long the page waits between reads with no live bill: a QR 3 s; an
 *  ended bill 3 s for a minute, then 15 s. A live one is the screen's
 *  BILL_READ_MS. */
export function idleReadEvery(endedForMs: number | null): number {
  return endedForMs !== null && endedForMs >= 60_000 ? 15_000 : 3_000;
}
