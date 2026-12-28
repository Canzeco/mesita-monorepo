import type { VoucherBasketItem } from "../../actions";
import type { PlaceProfileCatalogKey } from "../../i18n";
import { bonusAfterSec } from "../../lib/offers";
import type { MoneyVoucherKey, StandardVoucherKey } from "../../money-state";
import type { VoucherCatalogLine } from "../../place-detail";


export type Product = {
  key: StandardVoucherKey;
  /** The product's name on a receipt line and a spoken label. */
  name: PlaceProfileCatalogKey;
  /** The card's title, in capitals on the row. */
  short: PlaceProfileCatalogKey;
  /** The card's rule line, a catalog key (MESITA-5923); null says none. */
  brief: PlaceProfileCatalogKey | null;
};

// THE PACKS, NAMED, NEVER PRICED (MESITA-3362, MESITA-5134): every place
// sells the same packs, and the numbers on a row are the server's catalog
// line only, so a stale copy can never show an old price or bonus.
// THREE PACKS (Pato, 2026-12-27, MESITA-8093): Small, Medium and Big.
const STANDARD: Product[] = [
  // THE ROW SAYS THE SIZE, THE BADGE SAYS BONUS (Pato, 2026-11-28,
  // MESITA-5133): `short` is the row's name (Small · Medium · Big); `name` reads
  // "Small Bonus" for a receipt line and a spoken label, where no badge
  // stands beside it. A guest can buy these again and again: the row says no
  // rule while it fits (MESITA-5362), and the basket's caps (BASKET_MAX) are
  // the server's. The row's stock word is the server's too (MESITA-5300):
  // Sold out, or nothing while there is plenty or the room is unknown.
  { key: "voucher_200", name: "wordSmallBonus", short: "wordSmall", brief: null },
  { key: "voucher_1000", name: "wordMediumBonus", short: "wordMedium", brief: null },
  { key: "voucher_5000", name: "wordBigBonus", short: "wordBig", brief: null },
];

/** The vouchers a guest is shown, in one list (MESITA-5177): EVERY ONE,
 *  LOCKED OR NOT (Pato, 2026-11-17, MESITA-4220). A voucher not on sale yet
 *  is a locked row, never a missing one. The host opens the list by
 *  `?rewards=prepayment`. */
export function listedProducts(): Product[] {
  // The specials lead, then the standard packs (MESITA-4645).
  return [...STANDARD];
}

/** THE MOST OF ONE VOUCHER IN A BASKET (MESITA-4647): the server's own caps
 *  (`_shared/wallet/vouchers.ts` BASKET_MAX_QTY 5). The server refuses past them whatever this says. */
export const BASKET_MAX = {
  voucher_200: 5,
  voucher_1000: 5,
  voucher_5000: 5,
  // MESITA-7718: a Special voucher is bought alone, one unit (the server
  // answers special_alone past it). No basket holds one yet.
  special_small: 1,
  special_big: 1,
} satisfies Record<MoneyVoucherKey, number>;

/** How many of each voucher the guest picked on the Offers page. */
export type Basket = Partial<Record<StandardVoucherKey, number>>;

/** WHAT PAY CHARGES (MESITA-4647): the picked vouchers in the page's order,
 *  each clamped to its cap, the zero ones and the ones not buyable dropped.
 *  Pure: it decides the basket a card is charged for. */
export function basketItems(
  basket: Basket,
  buyable: (k: StandardVoucherKey) => boolean = () => true,
  catalog?: Partial<Record<StandardVoucherKey, VoucherCatalogLine>>,
): VoucherBasketItem[] {
  return listedProducts().flatMap((p) => {
    const raw = basket[p.key] ?? 0;
    const n = Number.isFinite(raw) ? Math.min(Math.max(0, Math.floor(raw)), BASKET_MAX[p.key]) : 0;
    if (n <= 0 || !buyable(p.key)) return [];
    // THE PRICE THE GUEST SAW (MESITA-5134): the buy door refuses a line whose
    // expected_cents is not today's price and credit with `price_changed`.
    const line = catalog?.[p.key];
    return [line ? { voucher: p.key, qty: n, expected_cents: { price_cents: line.price_cents, credit_cents: line.credit_cents } } : { voucher: p.key, qty: n }];
  });
}

/** One line of a purchase as the receipt draws it, copied when Pay is tapped. */
export type ReceiptLine = { key: StandardVoucherKey; short: string; qty: number; pay: string };

/** How a basket's charge ended, built from the copy taken at Pay (never the
 *  live pick or catalog, which may change while the bank answers). */
export type Receipt = {
  outcome: "paid" | "processing";
  lines: ReceiptLine[];
  pay: string;
  bonus: string | null;
  get: string;
  /** When the bonus lands (MESITA-5145: the paid part is ready at once). */
  readyAt: string | null;
  /** The bonus wait of the purchase, in seconds. */
  waitSec: number;
  /** The receipt's words, in cents, for "ready now" and "+$Y lands at". */
  priceCents: number;
  bonusCents: number;
  currency: string;
  card: { label: string; last4: string } | null;
  at: string;
};

/** The basket's sums from the server's catalog lines, or null when a line
 *  is missing (then nothing can be added up, and Pay waits). */
export function basketTotals(items: VoucherBasketItem[], catalog: Partial<Record<StandardVoucherKey, VoucherCatalogLine>>) {
  let price = 0;
  let bonus = 0;
  let credit = 0;
  let wait = 0;
  for (const i of items) {
    const line = catalog[i.voucher as StandardVoucherKey];
    if (!line) return null;
    price += line.price_cents * i.qty;
    bonus += line.bonus_cents * i.qty;
    credit += line.credit_cents * i.qty;
    // The bonus's wait (MESITA-5145); the paid part is ready at once.
    wait = Math.max(wait, bonusAfterSec(line));
  }
  return { price, bonus, credit, wait };
}
