import type { VoucherBasketItem } from "../../actions";
import type { PlaceProfileCatalogKey } from "../../i18n";
import { bonusAfterSec } from "../../lib/offers";
import type { MoneyVoucherKey } from "../../money-state";
import type { VoucherCatalogLine } from "../../place-detail";

export type Product = {
  key: MoneyVoucherKey;
  /** The product's name, small under the deal. */
  name: string;
  /** The card's title in a three-across row (MESITA-3451). */
  short: string;
  /** The card's limit in a three-across row, a catalog key (MESITA-5923). */
  brief: PlaceProfileCatalogKey | null;
};

// SMALL, MEDIUM AND BIG VOUCHER SINCE MESITA-3452 (Pato: "rename the other
// packages to small voucher, medium voucher, big voucher ... welcome
// voucher"); Standard, Standard Medium, Standard Large before.
// THE STANDARD THREE ARE NAMED, NOT PRICED (Pato, MESITA-3362): the deal
// line carries the amounts.
const STANDARD: Product[] = [
  // SMALL · MEDIUM · BIG (Pato, 2026-11-15, MESITA-4056): MX$200 +10%,
  // MX$500 +20% (the voucher_5000 key), MX$1,000 +30%. EACH KEY ITS PRICE
  // (Pato, 2026-11-16, MESITA-4152): Small MX$200 +10%, Medium MX$1,000 +20%
  // (voucher_1000), Big MX$5,000 +30% (voucher_5000). THE FULL NAME ON
  // EVERY ROW (Pato, 2026-11-23, MESITA-4737: "call them Small Voucher,
  // Medium Voucher, Big Voucher"): `short` reads the same as `name` now.
  // SMALL · MEDIUM · BIG BONUS FOR THE GUEST (Pato, 2026-11-24, MESITA-4875:
  // "voucher is confusing"); Business keeps Voucher.
  // THE ROW SAYS THE SIZE, THE BADGE SAYS BONUS (Pato, 2026-11-28,
  // MESITA-5133: "use (Welcome) (Small) (Medium) (Big). mention word bonus
  // in the percentage"): `short` is the row's name, Welcome · Small · Medium ·
  // Big; `name` keeps "Small Bonus" for a receipt line and a spoken label,
  // where no badge stands beside it.
  // ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the numbers are the server's
  // catalog lines only (Small MX$100, Medium MX$1,000, Big MX$10,000 today);
  // no row carries a price or a bonus of its own, so a stale copy can never
  // show an old one. Big is one per purchase.
  // EVERY ROW SAYS ITS RULE, THE SAME WORD (Pato, 2026-11-30, MESITA-5254:
  // "the subtitle must repeat: Only one. Unlimited. Unlimited. Unlimited ...
  // express that small medium and big are unlimited"): a guest can buy these
  // again and again. The basket's caps (BASKET_MAX) are the server's and
  // stay; "As many as you like" and "One Big per purchase" before.
  // STOCK, SAID AS STOCK (Pato, 2026-11-30, MESITA-5291: "Unlimited items or
  // stock for it to be clearer"): "Unlimited stock"; "Unlimited" before.
  // NOT UNLIMITED (Pato, 2026-11-30, MESITA-5300: "the stock is not
  // unlimited … like it's not unlimited but we have a lot"): the row's stock
  // word is the server's (Sold out; plenty says nothing, MESITA-5362; "Few
  // left" left with MESITA-5583); no word when the room is unknown.
  // TWO PACKS (Pato, 2026-12-11, MESITA-6667): Small MX$200 +10% and Big
  // MX$2,000 +20%; Medium is off sale and has no row.
  { key: "voucher_200", name: "Small Bonus", short: "Small", brief: null },
  { key: "voucher_5000", name: "Big Bonus", short: "Big", brief: null },
];

// SPECIAL OFFERS: WELCOME (Pato, 2026-11-22, MESITA-4645: "RETURN
// THE WELCOME BONUS. WELCOME AND THEN THE OTHER BONUSES."). Welcome is once
// per guest per place.
// WELCOME IS ON SALE AGAIN AT +30% OR +60% (Pato, 2026-11-28, MESITA-5124:
// "the welcome thing is the voucher, not the visit ... Welcome Voucher (+30%
// or 60%) $100MX just one"): a cashback line from MESITA-4698 until then.
// Welcome and Small both sell (MESITA-5336; MESITA-5134 hid Small while
// Welcome sold). The numbers are the server's catalog line.
// WELCOME IS GONE FOR THE MVP (Pato, 2026-12-06, MESITA-6212): no special
// offer; the page lists Small · Big (Medium left with MESITA-6667).
const SPECIAL: Product[] = [];

/** The Offers page's voucher list: TWO PANELS BY HOW MANY YOU CAN BUY
 *  (Pato, 2026-11-16, MESITA-4203: "both are prepayments ... IDK" → "Yes,
 *  rename"): SPECIAL OFFERS (Welcome once per place), then CLASSIC OFFERS, the three sizes, as many as you like (Pato,
 *  2026-11-17, MESITA-4218: "Classic Offers · Special Offers"; Standard Offers
 *  in MESITA-4216; Limited and
 *  Unlimited Vouchers in MESITA-4203).
 *  What the guest paid and the bonus land together 3 hours later (MESITA-4717).
 *  Instant / Prepayment Vouchers in MESITA-4198. One "Prepaid Vouchers" group from MESITA-4173,
 *  Special and Bonus Vouchers in MESITA-4154. The host still opens it by
 *  `?rewards=prepayment` or `?rewards=special`. */
// SPECIAL · CLASSIC LIVE IN HOW IT WORKS (MESITA-5177): the page is one list.

/** The vouchers a guest is shown: EVERY ONE, LOCKED OR NOT (Pato,
 *  2026-11-17, MESITA-4220). A voucher not on sale yet is a locked row,
 *  never a missing one. */
export function listedProducts(): Product[] {
  // The specials lead, then the standard packs (MESITA-4645).
  return [...SPECIAL, ...STANDARD];
}

/** THE MOST OF ONE VOUCHER IN A BASKET (MESITA-4647): the server's own caps
 *  (`_shared/wallet/vouchers.ts` BASKET_MAX_QTY 5; BASKET_ONE_ONLY Welcome
 *  and Big). The server refuses past them whatever this says. */
export const BASKET_MAX: Record<MoneyVoucherKey, number> = {
  voucher_welcome: 1,
  voucher_200: 5,
  voucher_1000: 5,
  voucher_5000: 1,
};

/** How many of each voucher the guest picked on the Offers page. */
export type Basket = Partial<Record<MoneyVoucherKey, number>>;

/** WHAT PAY CHARGES (MESITA-4647): the picked vouchers in the page's order,
 *  each clamped to its cap, the zero ones and the ones not buyable dropped.
 *  Pure: it decides the basket a card is charged for. */
export function basketItems(
  basket: Basket,
  buyable: (k: MoneyVoucherKey) => boolean = () => true,
  catalog?: Partial<Record<MoneyVoucherKey, VoucherCatalogLine>>,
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
export type ReceiptLine = { key: MoneyVoucherKey; short: string; qty: number; pay: string };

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
export function basketTotals(items: VoucherBasketItem[], catalog: Partial<Record<MoneyVoucherKey, VoucherCatalogLine>>) {
  let price = 0;
  let bonus = 0;
  let credit = 0;
  let wait = 0;
  for (const i of items) {
    const line = catalog[i.voucher as MoneyVoucherKey];
    if (!line) return null;
    price += line.price_cents * i.qty;
    bonus += line.bonus_cents * i.qty;
    credit += line.credit_cents * i.qty;
    // The bonus's wait (MESITA-5145); the paid part is ready at once.
    wait = Math.max(wait, bonusAfterSec(line));
  }
  return { price, bonus, credit, wait };
}
