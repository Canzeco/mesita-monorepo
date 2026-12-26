// The Premier Refill sweep (MESITA-3168): cron-premier-sync's first step.
// Refill packs a guest bought and never came back for are settled through
// the same settleRefillPurchase as consumer-premier-refill-get: paid → days
// added, expired → closed, refused → refunded in TEST or left refund_needed.
// The row and its settle are refill-purchase-rows.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { PURCHASE_COLUMNS, type RefillPurchase, settleRefillPurchase } from "./refill-purchase-rows.ts";

/** A Checkout younger than this is still the guest's to finish. */
const CHECKOUT_GRACE_MS = 2 * 60_000;

/** Settles the open and paid purchases of this mode older than the grace,
 *  oldest first. Answers how many changed status and how many threw, or the
 *  read's error when the purchases could not be read (nothing is settled). */
export async function sweepRefillPurchases(
  admin: SupabaseClient,
  stripe: StripeCall,
  { livemode, limit }: { livemode: boolean; limit: number },
): Promise<{ refills: number; failed: number } | { error: string }> {
  const counts = { refills: 0, failed: 0 };
  const older = new Date(Date.now() - CHECKOUT_GRACE_MS).toISOString();
  const { data: packs, error: packErr } = await admin
    .from("premier_refill_purchases")
    .select(PURCHASE_COLUMNS)
    .in("status", ["open", "paid"])
    .eq("livemode", livemode)
    .lt("created_at", older)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (packErr) return { error: packErr.message };
  const sweptAt = Date.now();
  for (const purchase of (packs ?? []) as RefillPurchase[]) {
    try {
      if ((await settleRefillPurchase(admin, stripe, purchase, sweptAt)) !== purchase.status) counts.refills++;
    } catch (err) {
      counts.failed++;
      console.error("[cron-premier-sync] refill", purchase.id, err);
    }
  }
  return counts;
}
