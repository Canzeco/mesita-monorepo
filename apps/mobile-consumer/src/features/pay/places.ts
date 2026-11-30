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
  /** The street address as the place reads it; absent from an older server. */
  address?: string | null;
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

/** Where it is, one line (the web's placeWhere, MESITA-5256): "350 m · Av.
 *  Garza Sada 2501"; the distance alone, the address alone, or null. */
export function placeWhere(p: Pick<PayPlace, "distance_m" | "address">): string | null {
  const m = p.distance_m;
  const far = m === null || m === undefined ? null : m < 1000 ? `${Math.round(m)} m` : `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} km`;
  const address = p.address?.trim() || null;
  return far && address ? `${far} · ${address}` : (far ?? address);
}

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


/** The tile that opened the list (the web's PayModal). */
export type PayDoor = "prepay" | "pay";

/** The guest holds credits here: the server's spendable amount, above 0. */
export function hasCredits(p: PayPlace): boolean {
  return (p.available_cents ?? 0) > 0;
}

/** YOUR CREDITS FIRST, then nearest; without a location, by name (the web's
 *  orderPlaces). Prepay and Pay are one list since MESITA-5197, so the
 *  places the guest holds credits at lead again (MESITA-5179's Pay order). */
export function orderPlaces(list: PayPlace[], located: boolean, door: PayDoor = "pay"): PayPlace[] {
  // THE DOOR SETS THE ORDER (Pato, 2026-11-29, MESITA-5207, the web's): from
  // Pay Bill your credits lead; from Prepay the places that sell lead.
  const credits = (p: PayPlace) => ((door === "pay" ? hasCredits(p) : placeBonuses(p).some((b) => b !== null)) ? 0 : 1);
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

/** The place's bonus per box, Welcome · Small · Medium · Big (the web's
 *  placeBonuses); null where it sells nothing for it. */
export function placeBonuses(p: Pick<PayPlace, "offers" | "vouchers_on_sale">): (number | null)[] {
  const all = prepayBonuses(p);
  return PREPAY_TILES.map((k) => all[VOUCHERS.indexOf(k)] ?? null);
}

/** FOUR BOXES, WELCOME FIRST (Pato, 2026-11-29, MESITA-5198: "add a fifth
 *  one. welcome"; the three without Welcome under MESITA-5194). */
export const PREPAY_TILES = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;
export const PREPAY_TILE_NAMES = ["Welcome", "Small", "Medium", "Big"] as const;

/** CASHBACK OFF IN THE MVP (MESITA-5145): a place accepts credits on its
 *  server flag alone; the cashback column and filter went. */
export function acceptsCredits(p: PayPlace): boolean {
  return p.credits_ok === true;
}

export function sellsVoucher(p: PayPlace): boolean {
  return prepayBonuses(p).some((pct) => pct !== null);
}
