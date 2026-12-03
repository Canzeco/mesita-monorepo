// Supabase Edge Function — supabase-cron-sync-premier (internal)
//
// MESITA-3168: keeps guest Upgrade days true to Stripe. pg_cron calls it
// every 5 minutes (job `sync-premier`):
//   1. Refill packs a guest bought and never came back for are settled
//      through the same settleRefillPurchase as consumer-web-get-premier-refill:
//      paid → days added, expired → closed, refused → refunded in TEST or
//      left refund_needed;
//   2. tiers are recomputed (also its own pg_cron job, recompute-premier).
// The business plan's steps (left Checkouts, charges in flight, renewals)
// left with the plans (MESITA-5423): Mesita never bills a place.
//
// There is no Stripe webhook: the EF name is the ACL and no caller prefix is
// Stripe's (Rules §2), so Mesita polls.
//
// Body: { limit?: number }  (default 100, max 500)
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { PURCHASE_COLUMNS, type RefillPurchase, settleRefillPurchase } from "../_shared/premier/premier-purchase.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** A Checkout younger than this is still the guest's to finish. */
const CHECKOUT_GRACE_MS = 2 * 60_000;

serveJson("supabase-cron-sync-premier", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = Math.min(Math.max(Number(body.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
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
      console.error("[supabase-cron-sync-premier] refill", purchase.id, err);
    }
  }

  // 2. Tiers follow time.
  const { error: recErr } = await admin.rpc("recompute_due_place_boosts");
  if (recErr) console.error("[supabase-cron-sync-premier] recompute", recErr.message);

  return json({ ok: true, ...counts });
});
