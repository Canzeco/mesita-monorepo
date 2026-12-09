// cron-premier-sync's re-read of lapsed Premier subscriptions (MESITA-6483).
//
// A live row (active or past_due) ends only on Stripe's word. If that word is
// lost (customer.subscription.deleted never delivered, or invoice.paid of a
// renewal never delivered), the row would sit with a period that has ended.
// place_premier_recompute stops counting such a row 3 days after its
// current_period_end (migration 20270128248000); this step puts it right from
// Stripe long before then: every live row whose period ended more than
// LAPSED_AFTER_MS ago is read back from Stripe and handed to
// applySubscription, as an event naming it would be. A renewal lands its new
// period (the tier stays); an ended subscription lands `canceled` (the tier
// drops, and the payer and owner are told as the webhook would tell them).
//
// An owner's take-over still `scheduled` past its first charge (MESITA-6488)
// is re-read the same way: a lost trial-end webhook would otherwise leave a
// year Stripe has billed looking unbilled. Stripe's answer lands it
// (scheduled → active retires the payer's row, as the webhook does).
//
// A subscription Stripe no longer has is left to the SQL bound and logged; a
// row with no subscription id is skipped (a live row always has one).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../_shared/integrations/stripe/stripe.ts";
import { SUBSCRIPTION_COLUMNS, subscriptionEventStore, type SubscriptionRow } from "../_shared/premier/premier-subscriptions.ts";
import { applySubscription, type SubDeps } from "../_shared/premier/subscription-events.ts";
import { premierNoticeSender, premierTakeOverSender } from "../_shared/premier/subscription-notices.ts";

/** A live row's period ended at least this long ago before the cron re-reads
 *  it: Stripe opens and charges the renewal invoice within about an hour of
 *  the period end, and the webhook normally lands it. */
export const LAPSED_AFTER_MS = 3 * 60 * 60 * 1000;

/** Live rows (active, past_due) in this mode whose current_period_end is
 *  before `endedBefore`, oldest first; then owners' take-overs still
 *  `scheduled` whose first charge (starts_at, Stripe's trial_end) is before
 *  it (MESITA-6488): a lost trial-end webhook leaves a paid year looking
 *  unbilled, which a cancel must never delete. */
export type LapsedReader = (endedBefore: string, livemode: boolean, limit: number) => Promise<SubscriptionRow[]>;

export function lapsedReader(admin: SupabaseClient): LapsedReader {
  return async (endedBefore, livemode, limit) => {
    const { data, error } = await admin
      .from("premier_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .in("status", ["active", "past_due"])
      .eq("livemode", livemode)
      .lt("current_period_end", endedBefore)
      .order("current_period_end", { ascending: true })
      .limit(limit);
    if (error) throw new Error(`premier_subscriptions lapsed: ${error.message}`);
    const live = (data ?? []) as SubscriptionRow[];
    const room = limit - live.length;
    if (room <= 0) return live;
    const sched = await admin
      .from("premier_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .eq("status", "scheduled")
      .eq("livemode", livemode)
      .lt("starts_at", endedBefore)
      .order("starts_at", { ascending: true })
      .limit(room);
    if (sched.error) throw new Error(`premier_subscriptions lapsed scheduled: ${sched.error.message}`);
    return [...live, ...((sched.data ?? []) as SubscriptionRow[])];
  };
}

export type LapsedCounts = { reread: number; gone: number; failed: number };

function isGone(err: unknown): boolean {
  return err instanceof StripeError && (err.httpStatus === 404 || err.code === "resource_missing");
}

/** Re-reads every lapsed live row from Stripe and applies what Stripe says.
 *  One row's failure is counted and logged; the others still run. */
export async function repairLapsed(deps: SubDeps, read: LapsedReader, limit: number): Promise<LapsedCounts> {
  const counts: LapsedCounts = { reread: 0, gone: 0, failed: 0 };
  const rows = await read(new Date(deps.nowMs - LAPSED_AFTER_MS).toISOString(), deps.livemode, limit);
  for (const row of rows) {
    if (!row.stripe_subscription_id) continue;
    try {
      let sub: Record<string, unknown>;
      try {
        sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`);
      } catch (err) {
        if (!isGone(err)) throw err;
        counts.gone++;
        console.error("[cron-premier-sync] lapsed_gone", JSON.stringify({ row_id: row.id, subscription_id: row.stripe_subscription_id }));
        continue;
      }
      const answer = await applySubscription(deps, `cron-premier-lapsed-${row.id}-${row.current_period_end ?? ""}`, sub, { row });
      if (answer.status === 200) counts.reread++;
      else counts.failed++;
    } catch (err) {
      counts.failed++;
      console.error("[cron-premier-sync] lapsed_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
    }
  }
  return counts;
}

/** The cron's step on the database: the real store, reader and senders (the
 *  payer's notice and the owner's offer, as the webhook wires them). A read
 *  that fails is counted, never thrown: the run's other steps still go. */
export async function sweepLapsed(admin: SupabaseClient, stripe: StripeCall, livemode: boolean, limit: number): Promise<LapsedCounts> {
  try {
    return await repairLapsed({
      subs: subscriptionEventStore(admin),
      stripe,
      livemode,
      nowMs: Date.now(),
      notices: premierNoticeSender(admin),
      takeOver: premierTakeOverSender(admin),
    }, lapsedReader(admin), limit);
  } catch (err) {
    console.error("[cron-premier-sync] lapsed", err);
    return { reread: 0, gone: 0, failed: 1 };
  }
}
