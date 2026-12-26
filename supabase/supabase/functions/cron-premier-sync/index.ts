// Supabase Edge Function — cron-premier-sync (internal)
//
// MESITA-3168: keeps guest Upgrade days true to Stripe. pg_cron calls it
// every 5 minutes (job `sync-premier`):
//   1. Refill packs a guest bought and never came back for are settled
//      through the same settleRefillPurchase as consumer-premier-refill-get:
//      paid → days added, expired → closed, refused → refunded in TEST or
//      left refund_needed;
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
import { sweepRefillPurchases } from "../_shared/premier/refill-sweep.ts";
import { sweepClosedPayerCustomers } from "../_shared/consumers/delete-history-free.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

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

  // 1. Refill packs left behind.
  const counts = await sweepRefillPurchases(admin, stripe, { livemode, limit });
  if ("error" in counts) return json({ ok: false, error: `refills_read: ${counts.error}` }, 500);

  // 2. Closed guests' Stripe customers that their close could not delete.
  const customers = await sweepClosedPayerCustomers(admin, stripe, livemode, limit);

  // 3. Tiers follow time.
  const { error: recErr } = await admin.rpc("place_premiers_recompute_due");
  if (recErr) {
    console.error("[cron-premier-sync] recompute", recErr.message);
    return json({ ok: false, error: `recompute_failed: ${recErr.message}`, ...counts, customers }, 500);
  }

  return json({ ok: true, ...counts, customers });
});
