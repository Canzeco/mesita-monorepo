import type { PrepayStatus } from "./api";

// THE BUY SCREEN'S OPEN ATTEMPTS (MESITA-5645). "Processing" is not bought: a
// purchase the bank has not decided, or one under review that was never paid,
// keeps its request id until the server says paid, failed or expired, or
// refuses it for good. The server tells a second purchase from the first only
// by its request id, so the id lives here, outside the screen: leaving the
// buy screen and coming back sends the same one, and the same purchase
// answers. One entry per place, voucher, card and price; gone with the app's
// memory, as the web's is with its page.

export type BuyAttempt = { id: string; tries: number };

const open = new Map<string, BuyAttempt>();

/** What one attempt is: a new price, card or voucher is another purchase. */
export function buyAttemptKey(a: { placeId: string; voucher: string; cardId: string; priceCents: number }): string {
  return `${a.placeId}:${a.voucher}:${a.cardId}:${a.priceCents}`;
}

export const buyAttempts = {
  /** The attempt this tap sends: the open one for the key, counted once
   *  more, else a new one with a request id from `newId`. */
  take(key: string, newId: () => string): BuyAttempt {
    const attempt = open.get(key) ?? { id: newId(), tries: 0 };
    attempt.tries += 1;
    open.set(key, attempt);
    return attempt;
  },
  /** The purchase ended (paid, failed, expired, or refused for good): the
   *  next tap is a new purchase. */
  end: (key: string) => void open.delete(key),
  has: (key: string) => open.has(key),
};

/** What the buy screen does with a purchase's status: only `paid` is bought;
 *  `failed` and `expired` end the attempt; anything else keeps waiting. */
export function buyStatusEnd(status: PrepayStatus): "bought" | "failed" | "waiting" {
  if (status === "paid") return "bought";
  if (status === "failed" || status === "expired") return "failed";
  return "waiting";
}

/** Said when the status reads run out with the purchase still undecided. */
export const STILL_CONFIRMING = "Your payment is still being confirmed. Nothing was added yet. Tap Pay to check again: you won't be charged twice.";
