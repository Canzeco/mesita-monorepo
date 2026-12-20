// A place's Premier subscription row, read only (MESITA-7478). Split from
// premier-subscription.ts (the one writer) so the one-time doors can ask
// "does this place renew by itself?" without importing the writer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type SubscriptionStatus = "open" | "active" | "past_due" | "ended" | "expired";

export type SubscriptionRow = {
  id: string;
  place_id: string;
  /** The owner whose card pays; null once that account is gone. */
  consumer_id: string | null;
  status: SubscriptionStatus;
  livemode: boolean;
  amount_cents: number;
  currency: string;
  stripe_checkout_session_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  stop_reason: "owner" | "owner_changed" | "place_off" | null;
  invoice_url: string | null;
  last_invoice_id: string | null;
  refusal_code: string | null;
  synced_at: string | null;
  created_at: string;
};

export const SUBSCRIPTION_COLUMNS =
  "id, place_id, consumer_id, status, livemode, amount_cents, currency, stripe_checkout_session_id, stripe_subscription_id, current_period_end, cancel_at_period_end, stop_reason, invoice_url, last_invoice_id, refusal_code, synced_at, created_at";

/** Statuses that hold the place's one live row. */
export const LIVE_STATUSES: readonly SubscriptionStatus[] = ["open", "active", "past_due"];

/** The place's live row in this Stripe mode (open, active or past_due), or
 *  null. Throws on a failed read. */
export async function liveSubscription(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<SubscriptionRow | null> {
  const { data, error } = await admin
    .from("premier_subscriptions")
    .select(SUBSCRIPTION_COLUMNS)
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .in("status", LIVE_STATUSES as unknown as string[])
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`premier_subscriptions: ${error.message}`);
  return ((data ?? []) as unknown as SubscriptionRow[])[0] ?? null;
}

/** Will this row charge again by itself? Paid (or retrying) and renewal on. Pure. */
export function renews(row: Pick<SubscriptionRow, "status" | "cancel_at_period_end"> | null): boolean {
  return row !== null && (row.status === "active" || row.status === "past_due") && !row.cancel_at_period_end;
}

/** Does the place renew Premier by itself? Then no door sells it a one-time
 *  year: nobody pays for a year the owner's subscription already covers. */
export async function placeRenews(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean> {
  return renews(await liveSubscription(admin, placeId, livemode));
}
