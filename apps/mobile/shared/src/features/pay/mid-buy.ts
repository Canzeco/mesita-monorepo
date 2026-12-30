import { heldSpecials } from "@/features/place";

import { buyAttempts } from "./buy-attempt";

// A PURCHASE LEFT UNDECIDED (MESITA-7728): the way back from its ticket to its
// buy screen. What is true about the money is the server's answer (pay-truth.ts).

/** The buy screen of an undecided purchase this phone still holds the request
 *  id of, or null (the app was closed since, or it was bought elsewhere).
 *  `cardId`: the saved card it was sent with; null (a wallet, or a twin the
 *  server resumed, MESITA-7791) can only be checked, never finished. */
export function heldBuyOf(purchaseId: string, guestId: string | null): { placeId: string; voucher: string; qty: number; name: string; cardId: string | null } | null {
  const special = heldSpecials.all().find((h) => h.guestId === guestId && h.purchaseId === purchaseId);
  if (special) return { placeId: special.placeId, voucher: special.row.voucher, qty: 1, name: "", cardId: special.cardId };
  return buyAttempts.ofPurchase(purchaseId, guestId) ?? null;
}
