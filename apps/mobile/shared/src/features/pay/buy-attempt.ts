import { onLeave } from "@/features/auth";
import i18n from "@/lib/i18n/config";

import type { PrepayStatus } from "./voucher-api";

// THE BUY SCREEN'S OPEN ATTEMPTS (MESITA-5645). "Processing" is not bought: a
// purchase the bank has not decided, or one under review that was never paid,
// keeps its request id until the server says paid, failed or expired, or
// that the purchase is closed (MESITA-5848: no other refusal frees it). The
// id lives here, outside the screen: leaving the buy screen and coming back
// sends the same one, and the same purchase answers. One entry per guest,
// place, voucher, quantity, card and price; gone with the app's memory, as the
// web's is with its page, and when the guest signs out (MESITA-7728: the next
// guest on this phone never reads another's undecided purchase). Then the
// server itself answers the next tap with the guest's open purchase (one per
// guest, place and voucher).

/** `held`: a try under this id ended undecided (its status reads ran out, or
 *  the screen was left while they ran), so a purchase may exist under it. */
export type BuyAttempt = { id: string; tries: number; held: boolean; purchase?: HeldBuy };

/** MESITA-7728: the purchase a held attempt is waiting on, whose it is, and
 *  the buy screen that shows it, so the screen can ask the server about it
 *  when it opens again and a ticket can lead back to it. `cardId`: the saved
 *  card the purchase was sent with, null for Apple Pay or Google Pay; only a
 *  card purchase can be finished from here, by its own request id. */
export type HeldBuy = { guestId: string | null; purchaseId: string; placeId: string; voucher: string; qty: number; name: string; cardId: string | null };

const open = new Map<string, BuyAttempt>();

// The guest left: nothing of theirs stays for the next one on this phone.
onLeave(() => open.clear());

/** What one attempt is: a new price, card, voucher or quantity is another
 *  purchase (the server refuses another basket under the same request id),
 *  and so is another guest's. */
export function buyAttemptKey(a: { guestId: string | null; placeId: string; voucher: string; qty: number; cardId: string; priceCents: number }): string {
  return `${a.guestId ?? ""}:${a.placeId}:${a.voucher}x${a.qty}:${a.cardId}:${a.priceCents}`;
}

export const buyAttempts = {
  /** The attempt this tap sends: the open one for the key, counted once
   *  more, else a new one with a request id from `newId`. */
  take(key: string, newId: () => string): BuyAttempt {
    const attempt = open.get(key) ?? { id: newId(), tries: 0, held: false };
    attempt.tries += 1;
    open.set(key, attempt);
    return attempt;
  },
  /** The purchase ended (paid, failed, expired, or closed): the next tap is
   *  a new purchase. With `id`, only that attempt: a late answer never ends
   *  the one after it. */
  end(key: string, id?: string) {
    if (id === undefined || open.get(key)?.id === id) open.delete(key);
  },
  /** A try ended undecided: the next tap's success is that earlier purchase. */
  hold(key: string, id?: string, purchase?: HeldBuy) {
    const attempt = open.get(key);
    if (!attempt || (id !== undefined && attempt.id !== id)) return;
    attempt.held = true;
    if (purchase) attempt.purchase = purchase;
  },
  has: (key: string) => open.has(key),
  /** MESITA-7728: this guest's held attempt of this voucher and quantity at
   *  the place whose purchase the server named, with its key. */
  heldAt(guestId: string | null, placeId: string, voucher: string, qty: number): { key: string; id: string; purchase: HeldBuy } | undefined {
    for (const [key, a] of open) {
      const p = a.purchase;
      if (a.held && p && p.guestId === guestId && p.placeId === placeId && p.voucher === voucher && p.qty === qty) return { key, id: a.id, purchase: p };
    }
    return undefined;
  },
  /** This guest's held attempt waiting on this purchase, if this phone still has it. */
  ofPurchase(purchaseId: string, guestId: string | null): HeldBuy | undefined {
    for (const a of open.values()) if (a.held && a.purchase?.purchaseId === purchaseId && a.purchase.guestId === guestId) return a.purchase;
    return undefined;
  },
  /** Whether this guest has an attempt still undecided. One held with no
   *  purchase named is nobody's to show: it never counts. */
  anyHeld(guestId: string | null): boolean {
    for (const a of open.values()) if (a.held && a.purchase?.guestId === guestId) return true;
    return false;
  },
  /** The guest left (sign-out): every attempt goes. */
  clear() {
    open.clear();
  },
};

/** MESITA-7728: buys that left the phone and have not been answered yet. */
let sending = 0;
export const buySends = {
  /** A buy leaves the phone; call the answer when it is answered or lost. */
  start(): () => void {
    sending += 1;
    let over = false;
    return () => {
      if (!over) sending -= 1;
      over = true;
    };
  },
  any: () => sending > 0,
};

/** What the buy screen does with a purchase's status: only `paid` is bought;
 *  `failed` and `expired` end the attempt; anything else keeps waiting. */
export function buyStatusEnd(status: PrepayStatus): "bought" | "failed" | "waiting" {
  if (status === "paid") return "bought";
  if (status === "failed" || status === "expired") return "failed";
  return "waiting";
}

/** Said when the status reads run out with the purchase still undecided (a catalog key). */
export const STILL_CONFIRMING = "pay.buy.stillConfirming";

/** Whether a refused buy frees the attempt's request id (MESITA-5848): only
 *  when the server says the purchase under it is closed. `closed` (a replay
 *  of a purchase that failed or expired), `card_declined` and
 *  `card_needs_auth` (the charge was cancelled and the rows released), and
 *  card_failed on the attempt's first try (it ends before any confirm). Any
 *  other answer keeps the id: a card_not_found, or a 404 for a place no
 *  longer active, can answer the replay of a purchase still under review,
 *  and a new id could start a second one. No answer, a 5xx, or in_progress
 *  may have charged. */
export function buyAttemptClosed(code: string | null, firstTry: boolean): boolean {
  if (code === "card_failed") return firstTry;
  return code === "closed" || code === "card_declined" || code === "card_needs_auth";
}

/** Said when a tap is answered by an earlier purchase of this voucher that
 *  went through meanwhile (MESITA-5848): not a fresh charge. */
export const EARLIER_WENT_THROUGH = {
  get title(): string {
    return i18n.t("pay.buy.earlierTitle");
  },
  get message(): string {
    return i18n.t("pay.buy.earlierLine");
  },
};

/** The same, naming the card the earlier purchase charged when the server
 *  named it (MESITA-5906): a purchase resumed from another card is still
 *  charged on the card it opened with. */
export function earlierWentThroughMessage(card: { brand: string; last4: string } | null): string {
  if (!card) return EARLIER_WENT_THROUGH.message;
  return i18n.t("pay.buy.earlierLineOn", { card: `${card.brand.toUpperCase()} •••• ${card.last4}` });
}

/** Whether a succeeded tap is an earlier purchase, not this tap's charge
 *  (MESITA-5848): the server resumed the guest's open twin, or an earlier try
 *  under this request id ended undecided (`heldAtTap`, read when the tap
 *  started). A kept attempt after a refusal (place_cap, a
 *  lost answer) is not held: its next success is this tap's charge. */
export function buyAnswerEarlier(resumed: boolean, heldAtTap: boolean): boolean {
  return resumed || heldAtTap;
}

/** How a purchase's status reads ended: bought, failed (or expired), still
 *  waiting when the time ran out, or `left`: the screen went away. */
export type BuyWaitEnd = "bought" | "failed" | "waiting" | "left";

/** The buy screen's status reads (MESITA-5848): every `everyMs` for
 *  `forMs`, stopping at once when `alive()` turns false, so a screen the
 *  guest left never navigates or sets state. A failed read is processing:
 *  it never throws. `everyMs` may be asked each wait (MESITA-5814: longer
 *  while the guest's channel is joined), and no wait runs past `forMs`
 *  (MESITA-5936), so "still confirming" shows on time. */
export async function waitForPurchase(o: {
  read: () => Promise<PrepayStatus>;
  alive: () => boolean;
  everyMs: number | (() => number);
  forMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<BuyWaitEnd> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = now() + o.forMs;
  while (now() < until) {
    if (!o.alive()) return "left";
    const status = await o.read().catch(() => "processing" as const);
    if (!o.alive()) return "left";
    const end = buyStatusEnd(status);
    if (end !== "waiting") return end;
    const every = typeof o.everyMs === "function" ? o.everyMs() : o.everyMs;
    const left = until - now();
    if (left <= 0) break;
    await sleep(Math.min(every, left));
  }
  return o.alive() ? "waiting" : "left";
}
