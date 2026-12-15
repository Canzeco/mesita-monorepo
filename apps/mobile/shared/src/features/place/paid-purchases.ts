// THE PURCHASE THAT CLEARS THE PICK (MESITA-5886, after MESITA-5650). The buy
// screen notes here the id of each purchase it saw paid, per place; the
// Offers screen keeps the id it saw when its checkout opened and clears the
// guest's pick once a new one shows. Only a paid purchase writes here: a gift
// that raises the guest's credit, or credit spent, never does. In the app's
// memory only, as the buy screen's open attempts (pay/buy-attempt.ts).

const last = new Map<string, string>();
const listeners = new Set<() => void>();

export const paidPurchases = {
  /** The buy screen saw this purchase paid at this place. */
  note(placeId: string, purchaseId: string) {
    if (!purchaseId || last.get(placeId) === purchaseId) return;
    last.set(placeId, purchaseId);
    for (const listener of listeners) listener();
  },
  /** The last purchase seen paid at this place, or null. */
  last: (placeId: string): string | null => last.get(placeId) ?? null,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Whether a purchase was paid since the checkout opened: `atCheckout` is the
 *  last paid id when it opened (undefined: no checkout open), `now` the last
 *  paid id today. Only a new paid id is a purchase. */
export function paidSinceCheckout(atCheckout: string | null | undefined, now: string | null): boolean {
  return atCheckout !== undefined && now !== null && now !== atCheckout;
}
