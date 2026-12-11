// Admin › Pricing's pure helpers (MESITA-6354): the answer's shape, reading
// a typed amount, and the bonus a percent gives. The server judges every
// save again; these only keep the Save button honest.

export type PricedVoucher = "voucher_200" | "voucher_1000" | "voucher_5000";
export const PRICED_VOUCHERS: readonly PricedVoucher[] = ["voucher_200", "voucher_1000", "voucher_5000"];
export const VOUCHER_NAME: Record<PricedVoucher, string> = { voucher_200: "Small", voucher_1000: "Medium", voucher_5000: "Big" };

/** A stored price: `{ default }`, one for every country (MESITA-6388). */
export type CountryPrices = { default: number } & Record<string, number>;
export type PlatformKey = "place_create_cents" | "premier_pro_cents" | "premier_max_cents";
export const PLATFORM_KEYS: readonly PlatformKey[] = ["place_create_cents", "premier_pro_cents", "premier_max_cents"];

/** MESITA-6390: the add funnel's weeks, counted by the server on each read. */
export type AddFunnel = {
  weeks: {
    week_start: string;
    steps: Record<"add_started" | "tier_shown" | "checkout_started" | "add_paid" | "place_added" | "add_abandoned", number>;
    added: { consumer: number; business: number };
  }[];
  capped: boolean;
};

/** A stored Stripe Price (MESITA-6460). */
export type StripePrice = { price_id: string; product_id: string; unit_amount_cents: number };

export type Pricing = {
  /** Null when the server could not count. */
  add_funnel: AddFunnel | null;
  currencies: { code: string; country: string }[];
  vouchers: { prices: Record<string, Record<PricedVoucher, number>>; bonus_bps: Record<PricedVoucher, number> };
  voucher_stamp: string;
  fee_bps: number;
  /** MESITA-6459: Mesita's fee on a bid (10%); absent from a server before it. */
  bid_fee_bps?: number | null;
  bonus_wait_sec: number;
  platform: Record<PlatformKey, CountryPrices>;
  platform_stamp: string;
  platform_updated_at: string | null;
  /** MESITA-6460: the Stripe Price each price charges in the server's
   *  Stripe mode; a key with none (or `null` when unread) has no Price yet. */
  stripe_prices?: Partial<Record<PlatformKey, StripePrice | null>> | null;
  stripe_livemode?: boolean;
  credit_line_sizes_usd_cents: number[];
  limits: {
    bonus_max_bps: number;
    voucher_price_max_cents: number;
    voucher_price_min_cents: Record<string, number>;
    platform_price_min_cents: number;
    platform_price_max_cents: number;
  };
};

/** An amount as typed ("1,000", "1000.50", "$5") in hundredths, or null.
 *  Plain digits, thousands commas, at most two decimals. */
export function toCents(s: string): number | null {
  const t = s.replace(/[$\s]/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Hundredths as the box shows them: "1000" or "1000.50". */
export function centsText(c: number): string {
  return c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2);
}

/** A percent as typed ("15", "12.5", "15 %") in basis points, or null. */
export function toBps(s: string): number | null {
  const t = s.replace("%", "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function pctText(bps: number): string {
  return bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2);
}

/** The bonus a price earns at a rate: the server's own rounding (down). */
export function bonusCents(priceCents: number, bonusBps: number): number {
  return Math.floor((priceCents * bonusBps) / 10000);
}

/** Premier Pro must cost less than Premier Max, or the Pro-to-Max upgrade
 *  breaks (MESITA-6375). A sentence, or null. One price for every country
 *  since MESITA-6388. TWIN of premierOrderBroken on the server. */
export function premierOrderBroken(pro: CountryPrices, max: CountryPrices): string | null {
  if (pro.default < max.default) return null;
  return `Premier Pro must cost less than Premier Max (Pro US$${(pro.default / 100).toFixed(2)}, Max US$${(max.default / 100).toFixed(2)}).`;
}
