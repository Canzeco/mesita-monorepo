// Supabase Edge Function — cron-premier-sync (internal)
//
// MESITA-3168: keeps guest Upgrade days true to Stripe. pg_cron calls it
// every 5 minutes (job `sync-premier`):
//   1. Refill packs a guest bought and never came back for are settled
//      through the same settleRefillPurchase as consumer-premier-refill-get:
//      paid → days added, expired → closed, refused → refunded in TEST or
//      left refund_needed;
//   2. Premier subscription reservations (MESITA-6463) past their Checkout's
//      expires_at + 5 minutes, and `unknown` rows two minutes old, are
//      settled from Stripe (subscription-events.ts settleDueReservations):
//      a paid session lands as checkout.session.completed would, any other
//      is closed and its row deleted, so a lost checkout.session.expired
//      frees the place within one run;
//   3. live subscriptions (active, past_due) whose period ended more than 3
//      hours ago are read back from Stripe and applied (MESITA-6483,
//      lapsed.ts repairLapsed): a lost invoice.paid or
//      customer.subscription.deleted is put right within one run, long
//      before place_premier_recompute's 3-day bound stops the tier; an
//      owner's take-over still `scheduled` more than 3 hours past its
//      starts_at (Stripe's trial_end) is read back the same way
//      (MESITA-6488): a lost trial-end webhook never leaves a paid year
//      looking unbilled;
//   4. closed guests' Stripe customers (MESITA-6477): an account close keeps
//      the customer a running Premier subscription bills (deleting it would
//      cancel the paid year at once); once no subscription of that guest in
//      this mode is live, reserved or scheduled, the customer is deleted at
//      Stripe and its consumer_stripe_customers row goes
//      (delete-history-free.ts sweepClosedPayerCustomers);
//   5. tiers are recomputed (also its own pg_cron job, recompute-premier).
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
import { subscriptionEventStore } from "../_shared/premier/premier-subscriptions.ts";
import { settleDueReservations } from "../_shared/premier/subscription-events.ts";
import { sweepClosedPayerCustomers } from "../_shared/consumers/delete-history-free.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { sweepLapsed } from "./lapsed.ts";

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

  // 2. Premier subscription reservations left behind.
  let subscriptions = { settled: 0, released: 0, failed: 0 };
  try {
    subscriptions = await settleDueReservations({ subs: subscriptionEventStore(admin), stripe, livemode, nowMs: Date.now() }, limit);
  } catch (err) {
    counts.failed++;
    console.error("[cron-premier-sync] subscriptions", err);
  }

  // 3. Live subscriptions whose period ended with no word from Stripe.
  const lapsed = await sweepLapsed(admin, stripe, livemode, limit);

  // 4. Closed guests' customers whose Premier subscription is over.
  const customers = await sweepClosedPayerCustomers(admin, stripe, livemode, limit);

  // 5. Tiers follow time.
  const { error: recErr } = await admin.rpc("place_premiers_recompute_due");
  if (recErr) {
    console.error("[cron-premier-sync] recompute", recErr.message);
    return json({ ok: false, error: `recompute_failed: ${recErr.message}`, ...counts, subscriptions, lapsed, customers }, 500);
  }

  return json({ ok: true, ...counts, subscriptions, lapsed, customers });
});
