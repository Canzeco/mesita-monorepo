/** The numbers the Pay list prints. The server decides them; these only read the fields. */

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

/** The vouchers a place may sell, Welcome first (MESITA-5178). */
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


/** The guest holds credits here: the server's spendable amount, above 0. */
export function hasCredits(p: PayPlace): boolean {
  return (p.available_cents ?? 0) > 0;
}

/** Nearest first; without a location, by name (MESITA-5134: no "Best
 *  offers", every place gives the same package). Prepay is the one list
 *  since MESITA-5194 (Pay Bill opens the QR), so credits no longer lead. */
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

/** THE OFFER, ONCE (MESITA-5194, the web's packageBonuses): each voucher's
 *  bonus from a place that sells (every place sells the same package), else
 *  the package default. */
export function packageBonuses(places: PayPlace[]): number[] {
  const source = places.find(sellsVoucher)?.offers ?? null;
  return PREPAY_TILES.map((k) => (source ? bonusPct(source, k) : voucherPct(null, k)));
}

/** THREE TILES, NO WELCOME (Pato, 2026-11-29, MESITA-5194: "for prepay just
 *  keep the three offers, don't include welcome"). */
export const PREPAY_TILES = ["voucher_200", "voucher_1000", "voucher_5000"] as const;
export const PREPAY_TILE_NAMES = ["Small", "Medium", "Big"] as const;

/** "350 m", "1.4 km" (the web's distanceWords). */
export function distanceWords(m: number | null): string | null {
  if (m === null) return null;
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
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

/** Prepay's one filter: every place, or the ones selling. */
export function passesShow(p: PayPlace, show: PayShow): boolean {
  return show === "all" || sellsVoucher(p);
}
