/** The numbers the Pay list prints. The server decides them; these only read the fields. */

import { moneyLabel } from "@/generated/shared/lib/money";
import { prepayOnSale, voucherPct } from "@/generated/shared/lib/offers";

export type VisitLine = "welcome" | "welcome_vip" | "returning" | "returning_vip";

export type PayOffers = {
  sell: string[];
  welcome_pct?: number | null;
  welcome_vip_pct?: number | null;
  returning_pct?: number | null;
  returning_vip_pct?: number | null;
  voucher_pct?: Record<string, number>;
  /** MESITA-5158: Admin › Offers' preview order. */
  preview_order?: string[] | null;
};

export type PayPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  distance_m: number | null;
  /** The place's currency ("mxn"); null from an older server. */
  currency?: string | null;
  /** The guest's spendable credits here (the server's; MESITA-5179). */
  available_cents?: number;
  /** MESITA-5134: the server's one Prepay flag; false shows no bonus. */
  vouchers_on_sale?: boolean;
  credits_ok?: boolean;
  offers_ok?: boolean;
  offers?: PayOffers | null;
  visit_line?: VisitLine;
};

/** Prepay's four columns, Welcome first (MESITA-5178; three sizes until then). */
export const VOUCHERS = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;

/** A voucher's bonus here: the row's number, else the package default
 *  (the shared offers rule). */
export function bonusPct(offers: PayOffers | null | undefined, key: string): number {
  return offers ? voucherPct(offers, key) : 0;
}

/** The bonus in each Prepay column for this guest (the web's
 *  prepayBonuses): each voucher's own where the place sells it to this
 *  guest; null where nothing is on sale (a dash). Welcome took Small's cell
 *  until MESITA-5178. */
export function prepayBonuses(p: Pick<PayPlace, "offers" | "vouchers_on_sale">): (number | null)[] {
  const o = p.offers;
  if (!o || !prepayOnSale({ sell: o.sell, vouchers_on_sale: p.vouchers_on_sale })) return VOUCHERS.map(() => null);
  return VOUCHERS.map((k) => {
    if (!o.sell.includes(k)) return null;
    const pct = bonusPct(o, k);
    return pct > 0 ? pct : null;
  });
}

/** The Prepay columns' names (the web's PREPAY_HEADS): the four vouchers,
 *  not their amounts (MESITA-5178). */
export const PREPAY_HEADS = ["Welcome", "Small", "Medium", "Big"] as const;

/** The guest holds credits here: the server's spendable amount, above 0. */
export function hasCredits(p: PayPlace): boolean {
  return (p.available_cents ?? 0) > 0;
}

/** "$34,756" for "$34,756.00MX": the Offers rows' whole amount (the offers
 *  screen's `whole`): no MX, no .00; an amount with cents keeps them. */
export function wholeMoney(cents: number, currency: string): string {
  return moneyLabel(cents, currency).replace(/MX$/, "").replace(/\.00$/, "");
}

/** Nearest first; without a location, by name (MESITA-5134: no "Best
 *  offers", every place gives the same package). PAY BILL PUTS YOUR CREDITS
 *  FIRST (Pato, 2026-11-29, MESITA-5179, the web's orderPlaces): on the pay
 *  list the places the guest holds credits at lead, in that same order, then
 *  the rest; it was one distance order for every place. Prepay unchanged. */
export function orderPlaces(list: PayPlace[], located: boolean, kind: "prepay" | "pay" = "prepay"): PayPlace[] {
  const credits = (p: PayPlace) => (kind === "pay" && hasCredits(p) ? 0 : 1);
  return list
    .map((p, i) => ({ p, i }))
    .sort(
      (a, b) =>
        credits(a.p) - credits(b.p) ||
        (located ? (a.p.distance_m ?? Number.POSITIVE_INFINITY) - (b.p.distance_m ?? Number.POSITIVE_INFINITY) : 0) ||
        (a.p.name ?? "").localeCompare(b.p.name ?? "", undefined, { sensitivity: "base" }) ||
        a.i - b.i,
    )
    .map(({ p }) => p);
}

/** CASHBACK OFF IN THE MVP (MESITA-5145): a place accepts credits on its
 *  server flag alone; the cashback column and filter went. */
export function acceptsCredits(p: PayPlace): boolean {
  return p.credits_ok === true;
}

export function sellsVoucher(p: PayPlace): boolean {
  return prepayBonuses(p).some((pct) => pct !== null);
}

export type PayShow = "all" | "one";

/** Prepay's one filter; Pay Bill has none since its cashback filter went (MESITA-5145). */
export function passesShow(p: PayPlace, kind: "prepay" | "pay", show: PayShow): boolean {
  if (show === "all" || kind === "pay") return true;
  return sellsVoucher(p);
}
