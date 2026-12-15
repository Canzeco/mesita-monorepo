// The Premier renewal door's shared parts (MESITA-6468, split from
// renewal-control.ts, MESITA-7052): the deps, the answers, who controls
// renewal, and the one renewal write (Stripe first, then the row).

import { json } from "../core/http.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { CatalogRead } from "../pricing/stripe-catalog.ts";
import type { RefillCheck, RefillTier } from "./premier-purchase.ts";
import type { RenewalStore, SubscriptionRow } from "./premier-subscriptions.ts";
import { longDay, RENEWAL_BEFORE_UPGRADE } from "./subscription-checkout.ts";
import { stateOf } from "./subscription-state.ts";

export type RenewalDeps = {
  store: RenewalStore;
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => number;
  flagOn: () => Promise<boolean>;
  place: (placeId: string) => Promise<RefillCheck>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  prices: () => Promise<Record<RefillTier, number>>;
  catalog: (tier: RefillTier, cents: number) => Promise<CatalogRead>;
  customer: (userId: string, email: string | null) => Promise<string>;
  missingKeyVar?: () => string;
  createTimeoutMs?: number;
};

// ── Answers ────────────────────────────────────────────────────────────────

export const refuse = (code: string, error: string, status: number, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, error, ...extra }, status);

export const notAvailable = () => refuse("not_available", "Premier subscriptions aren't available yet.", 404);
export const noSubscription = () => refuse("no_subscription", "This place has no Premier subscription.", 404);
export const payerOnly = () => refuse("payer_only", "Only the guest who pays this Premier can change its renewal.", 403);
export const notPayer = () =>
  refuse(
    "not_payer",
    "A guest pays this Premier, so only they can turn its renewal back on. You can take it over from its end date instead.",
    403,
  );
export const takeOverScheduled = (startsAt: string | null) =>
  refuse(
    "take_over_scheduled",
    startsAt ? `The owner's Premier starts on ${longDay(startsAt)}.` : "The owner is taking over this Premier.",
    409,
    startsAt ? { starts_at: startsAt } : {},
  );
export const createFailed = (flowId: string | null, retryable: boolean) =>
  refuse("checkout_create_failed", retryable ? "Couldn't open checkout. Try again in a minute." : "Stripe refused this checkout.", 502, {
    retryable,
    ...(flowId ? { flow_id: flowId } : {}),
  });

// ── Who controls renewal ───────────────────────────────────────────────────

/** The place's live owner, or null. Pure. */
export function liveOwnerOf(seats: readonly ManagerRow[], nowMs: number): string | null {
  return seats.find((s) => s.role === "owner" && isLiveManager(s, nowMs))?.consumer_id ?? null;
}

/** The place's paid row and an owner's take-over, from its rows. Pure. */
export function placeState(rows: readonly SubscriptionRow[]): { live: SubscriptionRow | null; takeOver: SubscriptionRow | null } {
  return {
    live: rows.find((r) => r.status === "active" || r.status === "past_due") ?? null,
    takeOver: rows.find((r) => r.status === "scheduled") ?? rows.find((r) => r.status === "pending_scheduled") ?? null,
  };
}

// ── Renewal on or off ──────────────────────────────────────────────────────

/** Stripe first, then the row from Stripe's answer. Throws on a Stripe or
 *  database failure (the caller answers). */
export async function writeRenewal(
  deps: Pick<RenewalDeps, "store" | "livemode">,
  stripe: StripeCall,
  row: SubscriptionRow,
  renews: boolean,
  idempotencyKey?: string,
): Promise<Record<string, unknown>> {
  const sub = await stripe(
    "POST",
    `subscriptions/${encodeURIComponent(row.stripe_subscription_id!)}`,
    // The renewal the webhook reads after Pro → Max is kept with it
    // (MESITA-6481): a toggle while an upgrade waits on its payment is never
    // undone by the value upgradeToMax wrote before it.
    { cancel_at_period_end: !renews, metadata: { [RENEWAL_BEFORE_UPGRADE]: renews ? "on" : "off" } },
    idempotencyKey ? { idempotencyKey } : undefined,
  );
  await deps.store.sync(row.id, stateOf(sub, { adopt: false, livemode: deps.livemode }));
  return sub;
}
