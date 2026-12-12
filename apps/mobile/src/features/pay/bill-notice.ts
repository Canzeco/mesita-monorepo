// THE ONE NOTICE OF PAY BILL (MESITA-6786): a single slot under the header,
// one line at a time, the one that matters most. A refused card speaks on its
// own row (pay-choice.ts), never here. No React, no network.

export type BillNotice = { tone: "amber" | "red" | "grey"; text: string };

/** Everything that could be said now, null for what is not true. */
export type BillNotices = {
  /** A card payment with no answer: "Don't pay again yet". It goes first: the
   *  no-connection line says the guest may pay normally, and here they may not. */
  lost: string | null;
  /** The phone cannot read the bill: the total on screen may be old. */
  offline: string | null;
  /** The waiter's phone is quiet, with its countdown. */
  away: string | null;
  /** Mesita settles this payment by hand, or the bank's check is open. */
  checking: string | null;
  /** What the last tap came to. */
  failed: string | null;
  changed: string | null;
  /** The clock's last minute, or its end. */
  ending: string | null;
  info: string | null;
};

const ORDER = [
  ["lost", "amber"],
  ["offline", "amber"],
  ["away", "amber"],
  ["checking", "grey"],
  ["failed", "red"],
  ["changed", "amber"],
  ["ending", "amber"],
  ["info", "grey"],
] as const satisfies readonly (readonly [keyof BillNotices, BillNotice["tone"]])[];

export function billNotice(all: BillNotices): BillNotice | null {
  for (const [key, tone] of ORDER) {
    const text = all[key];
    if (text) return { tone, text };
  }
  return null;
}
