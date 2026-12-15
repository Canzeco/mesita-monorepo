// The owner's take-over (MESITA-6468, split from renewal-control.ts,
// MESITA-7052): a Checkout that bills the owner from the payer's period
// end, after the payer's renewal goes off.

import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isStripeRefusal, type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { type CatalogRead, keyNotConfigured, missingStripeKeyVar } from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC } from "./boost.ts";
import { type RefillTier, REFILL_REFUSED } from "./premier-purchase.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import { ownerGate, subscriptionCheckoutParams, subscriptionLine, TIER_PRICE_KEY } from "./subscription-checkout.ts";
import { createFailed, noSubscription, placeState, refuse, type RenewalDeps, takeOverScheduled, writeRenewal } from "./renewal-core.ts";

/** Stripe refuses a trial_end less than 48 hours away; the Checkout may be
 *  paid up to 31 minutes after it opens, so an hour of room. */
export const TAKE_OVER_MIN_MS = 49 * 60 * 60 * 1000;

/** One Stripe create may take this long before it counts as a timeout. */
const CREATE_TIMEOUT_MS = 10_000;

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

// ── The owner's take-over ──────────────────────────────────────────────────

/** The take-over Checkout: the subscription Checkout with billing deferred
 *  to the payer's period end, and the payer's row named in metadata so the
 *  webhook can make sure its renewal is off. Pure. */
function takeOverParams(base: Record<string, unknown>, trialEndSec: number, payerRowId: string): Record<string, unknown> {
  const metadata = { ...(base.metadata as Record<string, unknown>), take_over_of: payerRowId };
  const subData = base.subscription_data as Record<string, unknown>;
  return {
    ...base,
    metadata,
    subscription_data: { ...subData, metadata: { ...(subData.metadata as Record<string, unknown>), take_over_of: payerRowId }, trial_end: trialEndSec },
  };
}

export async function takeOver(
  deps: RenewalDeps,
  user: Pick<AuthedUser, "id" | "email">,
  placeId: string,
  tier: RefillTier,
  returnUrl: string,
  door: string,
): Promise<Response> {
  const userId = user.id;
  const check = await deps.place(placeId);
  if (check.result !== "ok" && PLACE_REFUSALS.has(check.code ?? "")) {
    return json({ ok: false, code: check.code, error: REFILL_REFUSED[check.code!] });
  }
  const nowMs = deps.now();
  const gate = ownerGate(await deps.seats(placeId), userId, nowMs);
  if (gate) return gate;

  const { live, takeOver: open } = placeState(await deps.store.placeRows(placeId));
  if (!live || !live.stripe_subscription_id) return noSubscription();
  // The payer became the owner: nothing to take over, control is theirs.
  if (live.payer_id === userId) {
    return refuse("take_over_not_needed", "You already pay for this Premier; turn its renewal on or off here.", 409);
  }
  if (open?.status === "scheduled") return takeOverScheduled(live.current_period_end);
  const endMs = live.current_period_end ? Date.parse(live.current_period_end) : NaN;
  if (!Number.isFinite(endMs) || endMs - nowMs < TAKE_OVER_MIN_MS) {
    return refuse(
      "take_over_too_late",
      "This Premier year ends in less than two days. Turn its renewal off and subscribe once it ends.",
      409,
      live.current_period_end ? { ends_at: live.current_period_end } : {},
    );
  }
  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
  const stripe = deps.stripe;

  // An open take-over: the same tier's Checkout is answered again; any other
  // is closed and this one goes on.
  if (open) {
    const resumed = await settleOpenTakeOver(deps, stripe, open, userId, tier);
    if (resumed) return resumed;
  }

  let pack: Record<RefillTier, number>;
  try {
    pack = await deps.prices();
  } catch {
    return json(PRICES_UNREADABLE, 503);
  }
  let read: CatalogRead | null = null;
  try {
    read = await deps.catalog(tier, pack[tier]);
  } catch (err) {
    console.warn(`[${door}] catalog_price_missing`, JSON.stringify({ price_key: TIER_PRICE_KEY[tier], why: "read_failed", error: String(err) }));
  }
  const line = subscriptionLine(read, tier, pack[tier]);
  const customer = await deps.customer(userId, user.email ?? null);

  // The payer's renewal goes off first: the year they paid runs to its end,
  // and no second year is billed under the owner's.
  if (!live.cancel_at_period_end) {
    try {
      await writeRenewal(deps, stripe, live, false, `premier-take-over-${live.id}`);
    } catch (err) {
      console.error(`[${door}] payer_renewal_off_failed`, JSON.stringify({ row_id: live.id, error: String(err) }));
      return createFailed(null, true);
    }
  }

  const expiresAtSec = Math.floor(nowMs / 1000) + CHECKOUT_TTL_SEC;
  const expiresAt = new Date(expiresAtSec * 1000).toISOString();
  const inserted = await deps.store.insertTakeOver({ placeId, payerId: userId, tier, flowId: crypto.randomUUID(), expiresAt, livemode: deps.livemode });
  if (!inserted.ok) return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
  const row = inserted.row;
  const params = takeOverParams(
    subscriptionCheckoutParams({ customer, row, payerId: userId, placeName: check.name ?? "Mesita place", returnUrl, expiresAtSec, line }),
    Math.floor(endMs / 1000),
    live.id,
  );

  let session: Record<string, unknown>;
  try {
    session = await stripe("POST", "checkout/sessions", params, {
      idempotencyKey: row.id,
      signal: AbortSignal.timeout(deps.createTimeoutMs ?? CREATE_TIMEOUT_MS),
    });
  } catch (err) {
    if (isStripeRefusal(err)) {
      await deps.store.expire(row.id, null);
      console.error(`[${door}] take_over_refused`, JSON.stringify({ flow_id: row.flow_id, status: err.httpStatus, code: err.code }));
      return createFailed(row.flow_id, err.httpStatus === 429);
    }
    // No verdict: the row stays pending_scheduled; the cron net finds its
    // session by flow_id once its expiry passes, or the next press does.
    console.error(`[${door}] take_over_unknown`, JSON.stringify({ flow_id: row.flow_id, error: String(err) }));
    return createFailed(row.flow_id, true);
  }
  const sessionId = String(session.id ?? "");
  if (!(await deps.store.setTakeOverSession(row.id, sessionId))) {
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error(`[${door}] expire_failed`, JSON.stringify({ session_id: sessionId, error: String(err) }));
    }
    return createFailed(row.flow_id, true);
  }
  console.log(`[${door}] take_over`, JSON.stringify({ row_id: row.id, place_id: placeId, tier, payer_row_id: live.id, starts_at: live.current_period_end }));
  return json({ ok: true, url: session.url, mode: "subscription", flow_id: row.flow_id, expires_at: expiresAt, starts_at: live.current_period_end });
}

/** An open take-over Checkout: answered again when it is the caller's for
 *  the same tier, else closed and its row deleted (null: go on). A Checkout
 *  already paid is the webhook's: 409 take_over_scheduled. */
async function settleOpenTakeOver(
  deps: RenewalDeps,
  stripe: StripeCall,
  open: SubscriptionRow,
  userId: string,
  tier: RefillTier,
): Promise<Response | null> {
  if (open.stripe_checkout_session_id) {
    let session: Record<string, unknown> | null = null;
    try {
      session = await stripe("GET", `checkout/sessions/${encodeURIComponent(open.stripe_checkout_session_id)}`);
    } catch (err) {
      if (!(err instanceof StripeError && err.httpStatus === 404)) throw err;
    }
    if (session?.status === "complete") return takeOverScheduled(null);
    const expiresMs = typeof session?.expires_at === "number" ? session.expires_at * 1000 : 0;
    if (session?.status === "open" && expiresMs > deps.now()) {
      if (open.payer_id === userId && open.tier === tier && typeof session.url === "string") {
        return json({ ok: true, url: session.url, mode: "subscription", flow_id: open.flow_id, expires_at: open.expires_at, resumed: true });
      }
      try {
        await stripe("POST", `checkout/sessions/${encodeURIComponent(open.stripe_checkout_session_id)}/expire`);
      } catch {
        return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
      }
    }
  } else if (deps.now() - Date.parse(open.created_at) < 2 * 60 * 1000) {
    // Opened a moment ago and Stripe has not answered yet.
    return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
  }
  await deps.store.expire(open.id, open.stripe_checkout_session_id);
  return null;
}
