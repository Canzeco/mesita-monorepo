// Supabase Edge Function — cron-premier-sync (internal)
//
// MESITA-3168: keeps guest Upgrade days true to Stripe. pg_cron calls it
// every 5 minutes (job `sync-premier`):
//   1. Refill packs a guest bought and never came back for are settled
//      through the same settleRefillPurchase as consumer-premier-refill-get:
//      paid → days added, expired → closed, refused → refunded in TEST or
//      left refund_needed;
//   1b. Business subscriptions (MESITA-7478) are read again from Stripe
//      (premier-subscription.ts sweepSubscriptions): each paid invoice adds
//      its year once, and renewal stops when the payer no longer owns the place;
//   2. closed guests' Stripe customers (MESITA-6477, MESITA-7315) that the
//      close could not delete are deleted at Stripe and their
//      consumer_stripe_customers rows go
//      (delete-history-free.ts sweepClosedPayerCustomers);
//   3. tiers are recomputed (also its own pg_cron job, recompute-premier).
// The business plan's steps (left Checkouts, charges in flight, renewals)
// left with the plans (MESITA-5423): Mesita never bills a place.
//
// Stripe's webhook on Mesita's own account (webhook-stripe-platform-event,
// MESITA-5672) settles a pack the moment it is paid; this sweep is the net
// under it, for an event that never came.
//
// Body: { limit?: number }  (default 100, max 500)
// No Stripe key for this mode: { ok: true, skipped: "no_stripe_key" }.
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { PURCHASE_COLUMNS, type RefillPurchase, settleRefillPurchase } from "../_shared/premier/premier-purchase.ts";
import { sweepSubscriptions } from "../_shared/premier/premier-subscription.ts";
import { sweepClosedPayerCustomers } from "../_shared/consumers/delete-history-free.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** A Checkout younger than this is still the guest's to finish. */
const CHECKOUT_GRACE_MS = 2 * 60_000;

serveJson("cron-premier-sync", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = readLimit(body.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const key = boostStripeKey();
  if (!key) return json({ ok: true, skipped: "no_stripe_key" });
  const stripe = stripeClient(key);
  const livemode = boostLivemode();
  const counts = { refills: 0, failed: 0 };

  // 1. Refill packs left behind.
  const older = new Date(Date.now() - CHECKOUT_GRACE_MS).toISOString();
  const { data: packs, error: packErr } = await admin
    .from("premier_refill_purchases")
    .select(PURCHASE_COLUMNS)
    .in("status", ["open", "paid"])
    .eq("livemode", livemode)
    .lt("created_at", older)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (packErr) return json({ ok: false, error: `refills_read: ${packErr.message}` }, 500);
  const sweptAt = Date.now();
  for (const purchase of (packs ?? []) as RefillPurchase[]) {
    try {
      if ((await settleRefillPurchase(admin, stripe, purchase, sweptAt)) !== purchase.status) counts.refills++;
    } catch (err) {
      counts.failed++;
      console.error("[cron-premier-sync] refill", purchase.id, err);
    }
  }

  // 1b. MESITA-7478: the Business subscriptions, read again from Stripe: a
  // paid renewal adds its year, a failed one shows, an ended one ends, and
  // one whose payer no longer owns the place stops renewing.
  let subscriptions = { synced: 0, failed: 0 };
  try {
    subscriptions = await sweepSubscriptions(admin, stripe, livemode, limit);
  } catch (err) {
    console.error("[cron-premier-sync] subscriptions", String(err));
    counts.failed++;
  }

  // 2. Closed guests' Stripe customers that their close could not delete.
  const customers = await sweepClosedPayerCustomers(admin, stripe, livemode, limit);

  // 3. Tiers follow time.
  const { error: recErr } = await admin.rpc("place_premiers_recompute_due");
  if (recErr) {
    console.error("[cron-premier-sync] recompute", recErr.message);
    return json({ ok: false, error: `recompute_failed: ${recErr.message}`, ...counts, subscriptions, customers }, 500);
  }

  return json({ ok: true, ...counts, subscriptions, customers });
});
