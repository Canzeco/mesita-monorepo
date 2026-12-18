// Premier as a yearly Stripe subscription: its terms (MESITA-6462). The
// kind, the metadata key, the price keys and the yearly line every
// subscription path left on main shares. The start doors are gone
// (MESITA-7311); the add-a-place checkout and the webhook still read these
// until the rest of the path leaves (MESITA-7304).

import type { CatalogRead } from "../pricing/stripe-catalog.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import { refillLabel, refillPerk, type RefillTier } from "./premier-purchase.ts";

export const PREMIER_SUBSCRIPTION_KIND = "premier_subscription";

/** Subscription metadata upgradeToMax wrote before Pro → Max: "on" or
 *  "off", the renewal as it was. The webhook turns renewal back on after the
 *  upgrade only when it was "on" (MESITA-6481). */
export const RENEWAL_BEFORE_UPGRADE = "renewal_before_upgrade";

/** The price key a tier charges (platform_prices, platform_stripe_prices). */
export const TIER_PRICE_KEY = { 1: "premier_pro_cents", 2: "premier_max_cents" } as const;

/** The line: the stored yearly Price, or price_data on the stored Product
 *  (a Price for another amount) or an inline one. Pure. */
export function subscriptionLine(read: CatalogRead | null, tier: RefillTier, cents: number): Record<string, unknown> {
  if (read?.ok) return { price: read.price.priceId };
  const product = read && !read.ok && read.stale ? { product: read.stale.productId } : {
    product_data: { name: `${refillLabel(tier)} · ${refillPerk(tier)} · yearly` },
  };
  return { price_data: { currency: PREMIER_CURRENCY, unit_amount: cents, recurring: { interval: "year", interval_count: 1 }, ...product } };
}
