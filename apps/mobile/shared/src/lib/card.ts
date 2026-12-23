// WHEN A SAVED CARD HAS EXPIRED, ONCE (MESITA-5992). Pay, Buy and
// Me › Payment methods read it; none writes its own.

type CardExpiry = { exp_month: number; exp_year: number };

/** Past its expiry month. A card is good through the whole last month it
 *  shows ("08/29" pays on 31 August 2029). A missing month or year reads as
 *  expired: an unknown card is never picked to pay. */
export function cardExpired(card: CardExpiry, now: Date = new Date()): boolean {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return card.exp_year < y || (card.exp_year === y && card.exp_month < m);
}
