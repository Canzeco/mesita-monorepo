import { heldSpecials } from "@/features/place";

import { buyAttempts, buySends } from "./buy-attempt";

// MID-PURCHASE (MESITA-7728). A guest who tapped Pay and whose purchase is not
// decided keeps the buy screen while Payments is off: the routes that hide
// buying ask here before they send the guest away. It says only that this
// phone has something unfinished; whether it can be finished, and what is
// true about the money, is the server's answer (pay-truth.ts).

/** A buy is out, or one of this guest's purchases is still undecided. */
export function midBuy(guestId: string | null): boolean {
  return buySends.any() || buyAttempts.anyHeld(guestId) || heldSpecials.all().some((h) => h.guestId === guestId);
}

/** The buy screen of an undecided purchase this phone still holds the request
 *  id of, or null (the app was closed since, or it was bought elsewhere).
 *  `cardId`: the saved card it was sent with; null (a wallet, or a twin the
 *  server resumed, MESITA-7791) can only be checked, never finished. */
export function heldBuyOf(purchaseId: string, guestId: string | null): { placeId: string; voucher: string; qty: number; name: string; cardId: string | null } | null {
  const special = heldSpecials.all().find((h) => h.guestId === guestId && h.purchaseId === purchaseId);
  if (special) return { placeId: special.placeId, voucher: special.row.voucher, qty: 1, name: "", cardId: special.cardId };
  return buyAttempts.ofPurchase(purchaseId, guestId) ?? null;
}
