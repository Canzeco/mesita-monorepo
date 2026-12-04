// Premier (MESITA-2925; Boost MESITA-2789, Spotlight MESITA-1998 before it;
// code names keep `boost`).
//
// A place is never billed by Mesita (MESITA-5423): no plan, subscription or
// invoice. Its level, places.boost_tier (0 none, 1 Pro, 2 Max), comes only
// from Upgrade days in place_manual_premier: a guest buys them for a place
// (`_shared/premier/premier-purchase.ts`, source `purchase`) or Mesita gave them
// (source `admin`). place_boost_recompute keeps boost_tier in step.
//
//   place_manual_premier    the Upgrade days, running and queued
//   consumer_stripe_customers       one Stripe customer per guest (every guest checkout)

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../places/place-read.ts";

export const PREMIER_CURRENCY = "usd";

/** A Checkout lives this long (Stripe's minimum is 30 minutes). */
export const CHECKOUT_TTL_SEC = 31 * 60;

/** A price as Stripe's line names it: "99 USD", "999 USD", "41.23 USD". The
 *  code after the number, never a "$", which reads as pesos in Mexico (Pato,
 *  MESITA-3919: "mention the actual price in ... stripe"). */
export function usdText(cents: number): string {
  const whole = cents % 100 === 0;
  const n = (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
  return `${n} USD`;
}

/** The Premier factor a place's `boost_tier` (0..2) earns in the Area
 *  score: no level 1, Pro 2, Max 3, fixed (Pato, MESITA-5150: "leave it 1 2
 *  and 3 and tune that with the exponent"). Each recipe row's Premier
 *  exponent is the only dial: exponent 2 reads 1 · 4 · 9. */
export const PREMIER_FACTOR: Record<0 | 1 | 2, number> = { 0: 1, 1: 2, 2: 3 };

/** A place's stored `boost_tier` as a Premier rank: 1 or 2, else 0 (an
 *  unknown value never reads as Premier, MESITA-3041). */
export function premierRankOf(boostTier: number): 0 | 1 | 2 {
  return boostTier === 1 || boostTier === 2 ? boostTier : 0;
}

/** Upgrade days (Premier Refill, MESITA-3091 / MESITA-3163): prepaid days
 *  lifting a place, bought by a guest or given by Mesita. */
export type Manual = {
  id: string;
  place_id: string;
  tier: number;
  starts_at: string;
  ends_at: string;
  source: "admin" | "purchase";
  granted_by: string | null;
  created_at?: string;
};

export const MANUAL_COLUMNS = "id, place_id, tier, starts_at, ends_at, source, granted_by, created_at";

/** Stable key: one Stripe customer per guest and mode. */
export const customerKey = (consumerId: string, livemode: boolean) =>
  `premier-customer:${consumerId}:${livemode ? "live" : "test"}`;

// ── Reads ──────────────────────────────────────────────────────────────────

export async function readCustomer(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<string | null> {
  const { data, error } = await admin
    .from("consumer_stripe_customers")
    .select("stripe_customer")
    .eq("consumer_id", consumerId)
    .eq("livemode", livemode)
    .maybeSingle();
  if (error) throw new Error(`customer_read: ${error.message}`);
  return (data as { stripe_customer: string } | null)?.stripe_customer ?? null;
}

/** The place, through the browse view: name, state and its current tier. */
export async function readBoostPlace(
  admin: SupabaseClient,
  placeId: string,
): Promise<
  | {
    ok: true;
    place: { id: string; name: string | null; state: string | null; boost_tier: number; timezone: string | null } | null;
  }
  | { ok: false; error: string }
> {
  const { data, error } = await readPlaces(admin, "id, name, state, boost_tier, timezone")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { ok: false, error: `place_read: ${error.message}` };
  return { ok: true, place: (data ?? null) as { id: string; name: string | null; state: string | null; boost_tier: number; timezone: string | null } | null };
}
