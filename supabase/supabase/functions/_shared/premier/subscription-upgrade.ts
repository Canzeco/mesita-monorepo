// Pro → Max on a running Premier subscription (MESITA-6481, split from
// subscription-checkout.ts, MESITA-7052): Stripe proration, offered only to
// the owner who also pays.

import { json } from "../core/http.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { isStripeRefusal } from "../integrations/stripe/stripe.ts";
import { PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import type { CatalogRead } from "../pricing/stripe-catalog.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import type { RefillTier } from "./premier-purchase.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import {
  alreadyActive,
  createFailed,
  RENEWAL_BEFORE_UPGRADE,
  type SubscriptionDoorDeps,
  takeOverScheduled,
  TIER_PRICE_KEY,
} from "./subscription-checkout.ts";

// ── Pro → Max on a running subscription ────────────────────────────────────

export async function upgradeToMax(
  deps: SubscriptionDoorDeps,
  row: SubscriptionRow,
  userId: string,
  seats: ManagerRow[],
): Promise<Response> {
  const nowMs = deps.now();
  const ownsPlace = seats.some((s) => s.role === "owner" && isLiveManager(s, nowMs) && s.consumer_id === userId);
  // Only the payer's card can be charged: offered to an owner who also pays.
  if (!ownsPlace || row.payer_id !== userId) {
    return json({ ok: false, code: "owner_only", error: "Only the owner who pays this Premier can move it to Mesita Max." }, 403);
  }
  if (row.status === "past_due") {
    return json({ ok: false, code: "upgrade_blocked_past_due", error: "The last Premier payment failed; update the card before moving to Mesita Max." }, 409);
  }
  if (row.status !== "active" || !row.stripe_subscription_id) return alreadyActive();
  // An owner's take-over open or scheduled: refused before any Stripe call.
  const takeOver = await deps.takeOver(row.place_id);
  if (takeOver) return takeOverScheduled(takeOver.status === "scheduled" ? row.current_period_end : null);

  let pack: Record<RefillTier, number>;
  try {
    pack = await deps.prices();
  } catch {
    return json(PRICES_UNREADABLE, 503);
  }
  const stripe = deps.stripe!;
  const subPath = `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`;
  try {
    const sub = await stripe("GET", subPath);
    const item = (((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Record<string, unknown>[])[0];
    if (!item?.id) throw new Error("subscription has no item");
    let read: CatalogRead | null = null;
    try {
      read = await deps.catalog(2, pack[2]);
    } catch (err) {
      console.warn("[premier-subscription] catalog_price_missing", JSON.stringify({ price_key: TIER_PRICE_KEY[2], why: "read_failed", error: String(err) }));
    }
    const price = read?.ok ? { price: read.price.priceId } : {
      price_data: {
        currency: PREMIER_CURRENCY,
        unit_amount: pack[2],
        recurring: { interval: "year", interval_count: 1 },
        product: read && !read.ok && read.stale ? read.stale.productId : await deps.product(2),
      },
    };
    if (!read?.ok) console.warn("[premier-subscription] catalog_price_missing", JSON.stringify({ price_key: TIER_PRICE_KEY[2], why: "upgrade" }));
    // The renewal as it is now, for the webhook: it turns renewal back on
    // after the upgrade only when it was on here. Read again right before
    // the write (MESITA-6488): a renewal_off that landed during the catalog
    // calls above is never overwritten with the first read's "on". A pending
    // update takes no metadata, so it is its own update first. No
    // Idempotency-Key: setting a value is safe to repeat, and a key per value
    // would replay a stale write within Stripe's 24 hours (off, on, off
    // again would leave "on").
    const fresh = await stripe("GET", subPath);
    const renewalBefore = fresh.cancel_at_period_end === true ? "off" : "on";
    await stripe("POST", subPath, { metadata: { [RENEWAL_BEFORE_UPGRADE]: renewalBefore } });
    // The key names the line it sends (the stored Price, else the Product of
    // its price_data): a retry once a Price is stored is a new request.
    const lineId = "price" in price ? price.price : price.price_data.product;
    const updated = await stripe("POST", subPath, {
      items: [{ id: item.id, ...price }],
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
      expand: ["latest_invoice"],
    }, { idempotencyKey: `premier-upgrade-${row.id}-${pack[2]}-${lineId}` });
    const pending = updated.pending_update !== null && updated.pending_update !== undefined;
    const invoice = updated.latest_invoice as Record<string, unknown> | null | undefined;
    const url = pending && typeof invoice?.hosted_invoice_url === "string" ? invoice.hosted_invoice_url : undefined;
    // The row's tier is the webhook's to write (C8), once Stripe confirms.
    return json({ ok: true, upgraded: !pending, pending, ...(url ? { url } : {}) });
  } catch (err) {
    console.error("[premier-subscription] upgrade_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
    return createFailed(row.flow_id ?? row.id, !isStripeRefusal(err));
  }
}
