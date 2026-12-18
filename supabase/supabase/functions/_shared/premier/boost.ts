// Premier (MESITA-2925; Boost MESITA-2789, Spotlight MESITA-1998 before it;
// code names keep `boost`).
//
// A place has no subscription and no invoice from Mesita (MESITA-5423): each
// purchase is one Stripe Checkout payment on Mesita's own account, with no
// automatic renewal. Its level, places.premier_tier (0 none, 1 Pro, 2 Max;
// read as `boost_tier`, its wire name, through readPlaces),
// comes only from Upgrade days in place_manual_premier: bought for the place
// (`_shared/premier/premier-purchase.ts`, source `purchase`) by a guest while
// nobody owns it, or by its owner in the app or, behind genesis_premier_plans,
// in the Business Console (business-premier-start, MESITA-5733); or given by
// Mesita (source `admin`). place_premier_recompute keeps premier_tier in step.
//
//   place_manual_premier    the Upgrade days, running and queued
//   consumer_stripe_customers       one Stripe customer per buyer (every Premier checkout)

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../places/place-read.ts";

export const PREMIER_CURRENCY = "usd";

/** A Checkout lives this long (Stripe's minimum is 30 minutes). */
export const CHECKOUT_TTL_SEC = 31 * 60;

/** What a Premier slot multiplies a place's score by: the feed's Premier
 *  number (`params.feeds`, Admin › Discovery) for a Premier place, 1 for every
 *  other. Old Max days (tier 2, still running out) read as Premier
 *  (MESITA-7432), so ×1 really is off. A missing or unusable number reads 2;
 *  an unknown tier reads 1 (MESITA-3041). */
export function premierFactorOf(tier: number, premier = 2): number {
  if (premierRankOf(tier) === 0) return 1;
  return Number.isFinite(premier) && premier >= 1 ? premier : 2;
}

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

type BoostPlace = {
  id: string;
  name: string | null;
  state: string | null;
  boost_tier: number;
  timezone: string | null;
  currency: string | null;
};

/** The place, through the browse view: name, state and its current tier, and
 *  the timezone and currency its Monitor reads in (MESITA-5850). */
export async function readBoostPlace(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ ok: true; place: BoostPlace | null } | { ok: false; error: string }> {
  const { data, error } = await readPlaces(admin, "id, name, state, boost_tier, timezone, currency")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { ok: false, error: `place_read: ${error.message}` };
  return { ok: true, place: (data ?? null) as BoostPlace | null };
}
