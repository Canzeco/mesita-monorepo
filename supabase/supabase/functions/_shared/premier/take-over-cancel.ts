// Cancelling an owner's take-over before its first charge (MESITA-6482,
// split from renewal-control.ts, MESITA-7052): the payer's Turn off and the
// daily sweep (sweepTakeOvers, run by cron-premier-renewal-reminders).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { SUBSCRIPTION_COLUMNS, type SubscriptionRow } from "./premier-subscriptions.ts";
import { stateOf } from "./subscription-state.ts";
import { liveOwnerOf, refuse, type RenewalDeps, writeRenewal } from "./renewal-core.ts";
import { cancelUnpaid, keepOtherCollection, neverPaid } from "./renewal-unpaid.ts";

// ── Cancelling a take-over (MESITA-6482) ───────────────────────────────────

type TakeOverCancel =
  | { outcome: "canceled"; status: string }
  | { outcome: "renewal_off"; status: string; current_period_end: string | null }
  | { outcome: "billed"; status: string }
  | { outcome: "in_progress" };

/** Pure. Stripe may still delete this subscription with nothing charged:
 *  it is `trialing` and its trial ends in the future (MESITA-6488). */
function stillInTrial(sub: Record<string, unknown>, nowMs: number): boolean {
  return sub.status === "trialing" && typeof sub.trial_end === "number" && sub.trial_end * 1000 > nowMs;
}

/** Cancels a take-over before its first charge. `scheduled`: Stripe is read
 *  first (MESITA-6488), never the row's word alone. Still `trialing` with
 *  its trial_end ahead (nothing charged): cancelled at Stripe now, then the
 *  row from Stripe's answer (premier_subscription_sync, → canceled). Already
 *  canceled at Stripe: the row from that. Out of its trial with its first
 *  charge failing and nothing ever paid (MESITA-6491): cancelled now too, by
 *  the Turn off and the sweep alike. Billed already (a late or lost
 *  trial-end webhook): never deleted, so a paid year is never lost; the row
 *  is synced from Stripe, and then `onBilled` decides: "renewal_off" (the
 *  payer's own Turn off) turns its renewal off, as for any paid row;
 *  "skip" (the sweep) leaves it. `pending_scheduled`: its Checkout is
 *  expired at Stripe and the row deleted; a Checkout already paid is the
 *  webhook's a moment from now (`in_progress`, press again). Throws on a
 *  Stripe or database failure. */
async function cancelTakeOver(
  deps: Pick<RenewalDeps, "store" | "livemode" | "now">,
  stripe: StripeCall,
  row: SubscriptionRow,
  onBilled: "renewal_off" | "skip" = "renewal_off",
): Promise<TakeOverCancel> {
  if (row.status === "scheduled" && row.stripe_subscription_id) {
    const path = `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`;
    const now = await stripe("GET", path);
    const nowState = stateOf(now, { adopt: false, livemode: deps.livemode });
    if (nowState.status === "canceled") {
      await deps.store.sync(row.id, nowState);
      // A press after a cancel whose answer was lost (MESITA-6495): the
      // other places' collection still comes back.
      await keepOtherCollection(stripe, now, row);
      return { outcome: "canceled", status: nowState.status };
    }
    if (!stillInTrial(now, deps.now()) && (await neverPaid(stripe, now))) {
      // Its first charge failed and nothing was ever paid (MESITA-6491):
      // cancelled now, so no retry charges a year the payer declined.
      return { outcome: "canceled", status: await cancelUnpaid(deps, stripe, row) };
    }
    if (!stillInTrial(now, deps.now())) {
      // Stripe moved it out of its trial: the year is paid (or being paid).
      await deps.store.sync(row.id, nowState);
      if (onBilled === "skip") return { outcome: "billed", status: nowState.status };
      const sub = await writeRenewal(deps, stripe, row, false);
      const off = stateOf(sub, { adopt: false, livemode: deps.livemode });
      return { outcome: "renewal_off", status: off.status, current_period_end: off.current_period_end };
    }
    let sub: Record<string, unknown>;
    try {
      sub = await stripe("DELETE", path, undefined, { idempotencyKey: `premier-take-over-cancel-${row.id}` });
    } catch (err) {
      // Already cancelled at Stripe: read it back and write what it says.
      if (!(err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429)) throw err;
      sub = await stripe("GET", path);
      if (stateOf(sub, { adopt: false, livemode: deps.livemode }).status !== "canceled") throw err;
    }
    const state = stateOf(sub, { adopt: false, livemode: deps.livemode });
    await deps.store.sync(row.id, state);
    await keepOtherCollection(stripe, sub, row);
    return { outcome: "canceled", status: state.status };
  }
  if (row.status === "pending_scheduled") {
    const sessionId = row.stripe_checkout_session_id;
    if (sessionId) {
      let session: Record<string, unknown> | null = null;
      try {
        session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
      } catch (err) {
        if (!(err instanceof StripeError && err.httpStatus === 404)) throw err;
      }
      if (session?.status === "complete") return { outcome: "in_progress" };
      if (session?.status === "open") await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    }
    // No session yet: the take-over's own create sees the row gone and
    // expires whatever Stripe opened (setTakeOverSession answers false).
    await deps.store.expire(row.id, sessionId);
    return { outcome: "canceled", status: "canceled" };
  }
  return { outcome: "in_progress" };
}

export async function answerTakeOverCancel(deps: RenewalDeps, stripe: StripeCall, row: SubscriptionRow, door: string): Promise<Response> {
  try {
    const done = await cancelTakeOver(deps, stripe, row);
    if (done.outcome === "in_progress") {
      return refuse("in_progress", "Your take-over is being set up. Try again in a minute.", 409);
    }
    if (done.outcome === "renewal_off") {
      // Billed before the press: the year stands, only its renewal stops.
      console.log(`[${door}] take_over_billed_renewal_off`, JSON.stringify({ row_id: row.id, place_id: row.place_id }));
      // The paid year's end, from Stripe: the row's was the trial's end.
      return json({ ok: true, renews: false, status: done.status, current_period_end: done.current_period_end ?? row.current_period_end, subscription_id: row.id, take_over: true, billed: true });
    }
    console.log(`[${door}] take_over_canceled`, JSON.stringify({ row_id: row.id, place_id: row.place_id, from: row.status }));
    return json({ ok: true, renews: false, status: done.status, current_period_end: row.current_period_end, subscription_id: row.id, take_over: true });
  } catch (err) {
    console.error(`[${door}] take_over_cancel_failed`, JSON.stringify({ row_id: row.id, error: String(err) }));
    return refuse("stripe_unavailable", "We couldn't change the renewal right now. Try again later.", 503);
  }
}

/** The sweep's deps: a scheduled take-over's payer is checked against the
 *  place's owner seat today. */
export type SweepDeps = Pick<RenewalDeps, "store" | "stripe" | "livemode" | "now" | "seats"> & {
  /** `scheduled` rows of this mode, oldest first, at most `limit`. */
  scheduledRows: (livemode: boolean, limit: number) => Promise<SubscriptionRow[]>;
};

export type SweepReport = { checked: number; canceled: number; billed: number; failed: number };

/** A scheduled take-over whose payer no longer holds the place's live owner
 *  seat (the claim was revoked or expired) is cancelled before it bills
 *  (MESITA-6482); one Stripe already billed is synced and kept (`billed`,
 *  MESITA-6488). Never throws for one row; a failure is counted and the
 *  next run tries again. */
export async function sweepTakeOvers(deps: SweepDeps, limit = 200): Promise<SweepReport> {
  const report: SweepReport = { checked: 0, canceled: 0, billed: 0, failed: 0 };
  if (!deps.stripe) return report;
  const nowMs = deps.now();
  const rows = await deps.scheduledRows(deps.livemode, limit);
  for (const row of rows) {
    report.checked++;
    try {
      if (row.status !== "scheduled") continue;
      if (row.payer_id && liveOwnerOf(await deps.seats(row.place_id), nowMs) === row.payer_id) continue;
      const done = await cancelTakeOver(deps, deps.stripe, row, "skip");
      if (done.outcome === "canceled") {
        report.canceled++;
        console.log("[premier-take-over-sweep] canceled", JSON.stringify({ row_id: row.id, place_id: row.place_id }));
      } else if (done.outcome === "billed") {
        // Stripe already billed it (its trial-end webhook late or lost): a
        // paid year is never deleted; the row now says what Stripe says.
        report.billed++;
        console.log("[premier-take-over-sweep] billed_kept", JSON.stringify({ row_id: row.id, place_id: row.place_id, status: done.status }));
      }
    } catch (err) {
      report.failed++;
      console.error("[premier-take-over-sweep] row", row.id, err instanceof Error ? err.message : String(err));
    }
  }
  return report;
}

/** The sweep's read on the database. */
export function scheduledTakeOvers(admin: SupabaseClient): SweepDeps["scheduledRows"] {
  return async (livemode, limit) => {
    const { data, error } = await admin
      .from("premier_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .eq("status", "scheduled")
      .eq("livemode", livemode)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error) throw new Error(`premier_subscriptions scheduled read: ${error.message}`);
    return (data ?? []) as SubscriptionRow[];
  };
}
