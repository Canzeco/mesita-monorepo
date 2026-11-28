/** The numbers the Pay list prints. The server decides them; these only read the fields. */

import { prepayOnSale, voucherPct, welcomeHidesSmall } from "@/generated/shared/lib/offers";

export type VisitLine = "welcome" | "welcome_vip" | "returning" | "returning_vip";

export type PayOffers = {
  sell: string[];
  welcome_pct?: number | null;
  welcome_vip_pct?: number | null;
  returning_pct?: number | null;
  returning_vip_pct?: number | null;
  voucher_pct?: Record<string, number>;
};

export type PayPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  distance_m: number | null;
  /** The place's currency ("mxn"); null from an older server. */
  currency?: string | null;
  /** MESITA-5134: the server's one Prepay flag; false shows no bonus. */
  vouchers_on_sale?: boolean;
  credits_ok?: boolean;
  offers_ok?: boolean;
  offers?: PayOffers | null;
  visit_line?: VisitLine;
};

export const VOUCHERS = ["voucher_200", "voucher_1000", "voucher_5000"] as const;

/** A voucher's bonus here: the row's number, else the package default
 *  (the shared offers rule). */
export function bonusPct(offers: PayOffers | null | undefined, key: string): number {
  return offers ? voucherPct(offers, key) : 0;
}

/** The bonus in each Prepay column for this guest (the web's prepayBonuses,
 *  MESITA-5134): the $100 cell is Welcome's while it sells to this guest
 *  here, else Small's; null where nothing is on sale (a dash). */
export function prepayBonuses(p: Pick<PayPlace, "offers" | "vouchers_on_sale">): (number | null)[] {
  const o = p.offers;
  if (!o || !prepayOnSale({ sell: o.sell, vouchers_on_sale: p.vouchers_on_sale })) return VOUCHERS.map(() => null);
  return VOUCHERS.map((k) => {
    const key = k === "voucher_200" && welcomeHidesSmall(o.sell) ? "voucher_welcome" : k;
    if (!o.sell.includes(key)) return null;
    const pct = bonusPct(o, key);
    return pct > 0 ? pct : null;
  });
}

/** The Prepay columns' names in the place's currency (the web's
 *  prepayHeads): the package's sizes, MX$100 · 1,000 · 10,000, US$ and CA$
 *  5 · 50 · 500. Names only; every amount paid is the server's line. */
const PREPAY_SIZES: Record<string, readonly [number, number, number]> = {
  MXN: [100, 1_000, 10_000],
  USD: [5, 50, 500],
  CAD: [5, 50, 500],
};
export function prepayHeads(currency: string | null | undefined): string[] {
  const sizes = PREPAY_SIZES[(currency ?? "MXN").toUpperCase()] ?? PREPAY_SIZES.MXN;
  return sizes.map((n) => `$${n.toLocaleString("en-US")}`);
}

/** Nearest first; without a location, by name (MESITA-5134: no "Best
 *  offers", every place gives the same package). */
export function orderPlaces(list: PayPlace[], located: boolean): PayPlace[] {
  return list
    .map((p, i) => ({ p, i }))
    .sort(
      (a, b) =>
        (located ? (a.p.distance_m ?? Number.POSITIVE_INFINITY) - (b.p.distance_m ?? Number.POSITIVE_INFINITY) : 0) ||
        (a.p.name ?? "").localeCompare(b.p.name ?? "", undefined, { sensitivity: "base" }) ||
        a.i - b.i,
    )
    .map(({ p }) => p);
}

function visitBps(p: PayPlace): number {
  const o = p.offers;
  if (!o) return 0;
  const line = p.visit_line;
  const pct =
    line === "returning_vip" ? o.returning_vip_pct
    : line === "returning" ? o.returning_pct
    : line === "welcome_vip" ? (o.welcome_vip_pct !== undefined ? o.welcome_vip_pct : o.welcome_pct)
    : o.welcome_pct;
  return pct && pct > 0 ? Math.round(pct * 100) : 0;
}

export function cashbackBps(p: PayPlace): number {
  return p.offers && p.offers_ok ? visitBps(p) : 0;
}

export function acceptsCredits(p: PayPlace): boolean {
  return cashbackBps(p) > 0 || p.credits_ok === true;
}

export function sellsVoucher(p: PayPlace): boolean {
  return prepayBonuses(p).some((pct) => pct !== null);
}

export type PayShow = "all" | "one" | "cashback";

export function passesShow(p: PayPlace, kind: "prepay" | "pay", show: PayShow): boolean {
  if (show === "all") return true;
  if (kind === "prepay") return show === "one" && sellsVoucher(p);
  if (show === "cashback") return cashbackBps(p) > 0;
  return false;
}
