// Premier as a yearly Stripe subscription: its terms (MESITA-6462). The
// kind, the metadata key and the price keys every subscription path shares,
// the start's deps, its answers, the Checkout's shape and who may change the
// tier. The start itself is subscription-start.ts (split MESITA-7052); the
// reservation it settles, subscription-reservation.ts; Pro → Max,
// subscription-upgrade.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isLiveManager, type ManagerRow, ownerOnly } from "../business/place-access.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { premierPackForCharge } from "../pricing/platform-prices.ts";
import {
  type CatalogRead,
  ensureCatalogProduct,
  planCheckoutMetadata,
  readCatalogPrice,
} from "../pricing/stripe-catalog.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { checkRefill, type RefillCheck, refillLabel, refillPerk, type RefillTier } from "./premier-purchase.ts";
import { renewalStore, type SubscriptionRow, type SubscriptionStore, subscriptionStore } from "./premier-subscriptions.ts";
import { claimRequired, placeManagedByOwner, type UpgradeFunnel, upgradeFunnel } from "./upgrade-funnel.ts";

export const PREMIER_SUBSCRIPTION_KIND = "premier_subscription";

/** Subscription metadata upgradeToMax writes before Pro → Max: "on" or
 *  "off", the renewal as it was. The webhook turns renewal back on after the
 *  upgrade only when it was "on" (MESITA-6481). */
export const RENEWAL_BEFORE_UPGRADE = "renewal_before_upgrade";

/** The price key a tier charges (platform_prices, platform_stripe_prices). */
export const TIER_PRICE_KEY = { 1: "premier_pro_cents", 2: "premier_max_cents" } as const;

/** A reservation with no session this long is a start that died (or timed
 *  out) before Stripe answered: the next start reconciles it with Stripe. */
export const RECONCILE_AFTER_MS = 2 * 60 * 1000;

/** At most two retries after the first Stripe call (plan step 2). */
export const MAX_CREATE_RETRIES = 2;

/** One Stripe create may take this long before it counts as a timeout. */
export const CREATE_TIMEOUT_MS = 10_000;

/** What the start needs; `subscriptionDoorDeps` wires the real ones. */
export type SubscriptionDoorDeps = {
  store: SubscriptionStore;
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => number;
  place: (placeId: string, tier: RefillTier) => Promise<RefillCheck>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  prices: () => Promise<Record<RefillTier, number>>;
  catalog: (tier: RefillTier, cents: number) => Promise<CatalogRead>;
  customer: (userId: string, email: string | null) => Promise<string>;
  /** The Product a yearly Price is made on when none is stored (upgrade only). */
  product: (tier: RefillTier) => Promise<string>;
  createTimeoutMs?: number;
  missingKeyVar?: () => string;
  /** The upgrade funnel (MESITA-6467); absent, nothing is tracked. */
  funnel?: UpgradeFunnel;
  /** The place's owner's take-over row (scheduled, else pending_scheduled),
   *  or null (MESITA-6481). Throws. */
  takeOver: (placeId: string) => Promise<SubscriptionRow | null>;
};

export function subscriptionDoorDeps(
  admin: SupabaseClient,
  money: { stripe: StripeCall | null; livemode: boolean },
  seats: (placeId: string) => Promise<ManagerRow[]>,
): SubscriptionDoorDeps {
  return {
    store: subscriptionStore(admin),
    stripe: money.stripe,
    livemode: money.livemode,
    now: () => Date.now(),
    place: (placeId, tier) => checkRefill(admin, placeId, tier, { upgradeOk: true }),
    seats,
    prices: () => premierPackForCharge(admin),
    catalog: (tier, cents) => readCatalogPrice(admin, TIER_PRICE_KEY[tier], cents, money.livemode),
    customer: (userId, email) => ensureCustomer(admin, money.stripe!, userId, email, money.livemode),
    product: (tier) => ensureCatalogProduct(money.stripe!, TIER_PRICE_KEY[tier]),
    funnel: upgradeFunnel(admin),
    takeOver: async (placeId) => {
      const rows = await renewalStore(admin).placeRows(placeId);
      return rows.find((r) => r.status === "scheduled") ?? rows.find((r) => r.status === "pending_scheduled") ?? null;
    },
  };
}

// ── Answers ────────────────────────────────────────────────────────────────

/** "Dec 3, 2027", in UTC. */
export function longDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "14:05 UTC". */
function clockUtc(iso: string): string {
  return `${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
}

export function alreadyActive(retryAfter: string | null = null): Response {
  return json({
    ok: false,
    code: "premier_already_active",
    error: retryAfter
      ? `Someone is completing payment for Premier at this place; try again after ${clockUtc(retryAfter)}.`
      : "This place already has Premier.",
    ...(retryAfter ? { retry_after: retryAfter } : {}),
  }, 409);
}

export function packActive(endsAt: string): Response {
  return json({
    ok: false,
    code: "premier_pack_active",
    error: `Your current Premier year runs until ${longDay(endsAt)}; you can subscribe from then.`,
    ends_at: endsAt,
  }, 409);
}

/** The owner's take-over is open or scheduled (MESITA-6481): Pro → Max
 *  would bill a year the take-over bills too; so would a new subscription
 *  (MESITA-6601). `own`: the caller is the take-over's payer. */
export function takeOverScheduled(startsAt: string | null, own = false): Response {
  return json({
    ok: false,
    code: "take_over_scheduled",
    error: startsAt
      ? `The owner's Premier starts on ${longDay(startsAt)}.`
      : own
      ? "Your Premier for this place is already scheduled; it starts on its own."
      : "The owner is taking over this Premier.",
    ...(startsAt ? { starts_at: startsAt } : {}),
  }, 409);
}

export function createFailed(flowId: string, retryable: boolean): Response {
  return json({
    ok: false,
    code: "checkout_create_failed",
    error: retryable ? "Couldn't open checkout. Try again in a minute." : "Stripe refused this checkout.",
    retryable,
    flow_id: flowId,
  }, 502);
}

// ── Stripe's shapes ────────────────────────────────────────────────────────

/** The Checkout for one reservation: a yearly subscription, card only. Pure. */
export function subscriptionCheckoutParams(args: {
  customer: string;
  row: Pick<SubscriptionRow, "id" | "place_id" | "flow_id" | "tier">;
  payerId: string;
  placeName: string;
  returnUrl: string;
  expiresAtSec: number;
  /** The stored Price, or the yearly price_data the line falls back to. */
  line: Record<string, unknown>;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const metadata = {
    ...planCheckoutMetadata({ kind: PREMIER_SUBSCRIPTION_KIND, placeId: args.row.place_id, payerId: args.payerId, flowId: args.row.flow_id }),
    reservation_id: args.row.id,
    tier: String(args.row.tier),
  };
  return {
    mode: "subscription",
    payment_method_types: ["card"],
    customer: args.customer,
    client_reference_id: args.row.id,
    // The apps' return path already reads ?refill=<session> (MESITA-5448).
    success_url: `${args.returnUrl}${sep}refill={CHECKOUT_SESSION_ID}`,
    cancel_url: args.returnUrl,
    expires_at: args.expiresAtSec,
    metadata,
    subscription_data: {
      metadata,
      description: `${refillLabel(args.row.tier)} · ${refillPerk(args.row.tier)} · ${args.placeName}`.slice(0, 500),
    },
    line_items: [{ quantity: 1, ...args.line }],
  };
}

/** The line: the stored yearly Price, or price_data on the stored Product
 *  (a Price for another amount) or an inline one. Pure. */
export function subscriptionLine(read: CatalogRead | null, tier: RefillTier, cents: number): Record<string, unknown> {
  if (read?.ok) return { price: read.price.priceId };
  const product = read && !read.ok && read.stale ? { product: read.stale.productId } : {
    product_data: { name: `${refillLabel(tier)} · ${refillPerk(tier)} · yearly` },
  };
  return { price_data: { currency: PREMIER_CURRENCY, unit_amount: cents, recurring: { interval: "year", interval_count: 1 }, ...product } };
}

// ── Who may change the tier ────────────────────────────────────────────────

/** Pure. null when the caller is the place's live owner; else the refusal:
 *  nobody owns it → claim_required, an editor → owner_only, anyone else →
 *  place_managed_by_owner. */
export function ownerGate(seats: readonly ManagerRow[], userId: string, nowMs: number): Response | null {
  const live = seats.filter((s) => isLiveManager(s, nowMs));
  const owners = live.filter((s) => s.role === "owner");
  if (owners.some((s) => s.consumer_id === userId)) return null;
  if (owners.length === 0) return claimRequired();
  if (live.some((s) => s.consumer_id === userId)) return ownerOnly();
  return placeManagedByOwner();
}
