// A SAVED CARD'S TWO RULES, ONCE (MESITA-5992): the deleted web guest app's isExpired
// (deleted with the web guest app, MESITA-6289) and the card its Pay Bill offer
// picks (BillOfferBox: the first that has not expired). Pay, Buy and
// Me › Payment methods read these; none writes its own.

export type CardExpiry = { exp_month: number; exp_year: number };

/** Past its expiry month. A card is good through the whole last month it
 *  shows ("08/29" pays on 31 August 2029). A missing month or year reads as
 *  expired: an unknown card is never picked to pay. */
export function cardExpired(card: CardExpiry, now: Date = new Date()): boolean {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return card.exp_year < y || (card.exp_year === y && card.exp_month < m);
}

/** The card a purchase uses: the first one not expired, in the server's
 *  order (the web's rule). None: null. */
export function pickCard<T extends CardExpiry>(cards: readonly T[], now: Date = new Date()): T | null {
  return cards.find((card) => !cardExpired(card, now)) ?? null;
}
