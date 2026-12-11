// A place's first Premier purchase (MESITA-6698, Pato 2026-12-11: a referral
// code counts "only on a place's first Premier purchase, never on later
// years"). The server's test: no Premier year for this place was ever paid in
// this Stripe mode, whether bought on its own (premier_refill_purchases) or
// with the add (place_creation_payments with a plan). A paid year that was
// refunded later still counts: it was a purchase, and the rule must not let a
// refund reopen a discount (decision, MESITA-6698). Admin grants are not
// purchases and are not read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Whether the place has ever paid for Premier in this Stripe mode. Throws on
 *  a failed read, so a start fails closed rather than discounting a renewal. */
export async function placeHadPremierPurchase(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean> {
  const [refills, adds] = await Promise.all([
    admin
      .from("premier_refill_purchases")
      .select("id", { count: "exact", head: true })
      .eq("place_id", placeId)
      .eq("livemode", livemode)
      .not("paid_at", "is", null),
    admin
      .from("place_creation_payments")
      .select("id", { count: "exact", head: true })
      .eq("place_id", placeId)
      .eq("livemode", livemode)
      .gt("plan_tier", 0)
      .not("paid_at", "is", null),
  ]);
  if (refills.error) throw new Error(`premier_refill_purchases read: ${refills.error.message}`);
  if (adds.error) throw new Error(`place_creation_payments read: ${adds.error.message}`);
  return (refills.count ?? 0) > 0 || (adds.count ?? 0) > 0;
}
