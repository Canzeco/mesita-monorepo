// Who turns a Premier subscription's renewal on or off, and the owner's
// take-over (MESITA-6468, pricing plan step 5). consumer-premier-renewal (the
// payer, or an owner signed in on the phone) and business-premier-renewal
// (the owner in the Business Console) both run handleRenewal. Behind the
// `premier_subscriptions` flag: off, both answer 404 not_available.
//
// Control is read, never stored: the place's live owner seat decides it
// when the toggle is pressed. A place nobody owns: the payer. A place with
// a verified owner: the owner, whoever pays. So a claim takes renewal_on
// from the payer at once ("Managed by the owner", 403
// place_managed_by_owner), a revoked claim gives it back, and a payer who
// becomes the owner keeps paying with nothing cancelled.
//
// Whoever's card pays can always stop it (MESITA-6482): renewal_off from the
// payer is never refused, claim or no claim, and the payer of a take-over
// (scheduled or pending_scheduled) cancels it with renewal_off before its
// first charge. A scheduled take-over whose payer no longer holds the owner
// seat is cancelled by the daily sweep (sweepTakeOvers, run by
// cron-premier-renewal-reminders). Every cancel here is followed by
// resumeOtherCollection (MESITA-6495, keep-collection.ts): Stripe's cancel
// stops every invoice of the customer, so the same user's other places'
// renewals get their collection back.
//
//   renewal_on · renewal_off   the place's paid row (active or past_due):
//       Stripe's cancel_at_period_end first, then the row from Stripe's
//       answer (premier_subscription_sync). renewal_off on a past_due row
//       that never paid anything (a take-over whose first charge failed,
//       MESITA-6491) cancels it at Stripe now instead. Turning renewal back on is
//       refused while the owner's take-over is open or scheduled (409
//       take_over_scheduled): two subscriptions would bill the same year.
//       An owner turns a guest-paid renewal OFF, never back ON (403
//       not_payer, MESITA-6473): Mesita never re-arms a guest's card on
//       someone else's word; the owner takes over or subscribes instead.
//   take_over   the owner takes billing over from a payer who is someone
//       else. Stripe cannot move a subscription to another customer, so the
//       payer's keeps running to its period end with renewal off, and the
//       owner opens a Checkout (mode subscription, the chosen tier,
//       subscription_data.trial_end = the payer's period end) stored first
//       as pending_scheduled, then scheduled (Stripe `trialing`) once the
//       card is taken (the webhook, subscription-events.ts). Billing starts
//       on that date; when it turns active, premier_subscription_sync
//       retires the payer's row first, in the same transaction. No refund,
//       no mid-period change: an owner who wants Max picks Max here, from
//       the period end. A period end under 48 hours away (Stripe's trial
//       minimum, plus an hour for the Checkout to be paid) is refused 409
//       take_over_too_late: the owner turns renewal off and subscribes once
//       the payer's year ends.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, type StripeCall, StripeError, stripeClient } from "../integrations/stripe/stripe.ts";
import { flagOn } from "../core/flags.ts";
import { refillSeats } from "./refill-checkout.ts";
import { isUuid } from "../places/place-id.ts";
import { premierPackForCharge, PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { type CatalogRead, keyNotConfigured, missingStripeKeyVar, readCatalogPrice } from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC } from "./boost.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { checkRefill, type RefillCheck, type RefillTier, REFILL_REFUSED } from "./premier-purchase.ts";
import { type RenewalStore, renewalStore, SUBSCRIPTION_COLUMNS, type SubscriptionRow } from "./premier-subscriptions.ts";
import { longDay, ownerGate, RENEWAL_BEFORE_UPGRADE, subscriptionCheckoutParams, subscriptionLine, TIER_PRICE_KEY } from "./subscription-checkout.ts";
import { stateOf } from "./subscription-events.ts";
import { resumeOtherCollection } from "./keep-collection.ts";
import { placeManagedByOwner } from "./upgrade-funnel.ts";

/** Stripe refuses a trial_end less than 48 hours away; the Checkout may be
 *  paid up to 31 minutes after it opens, so an hour of room. */
export const TAKE_OVER_MIN_MS = 49 * 60 * 60 * 1000;

/** One Stripe create may take this long before it counts as a timeout. */
const CREATE_TIMEOUT_MS = 10_000;

export type RenewalAction = "renewal_on" | "renewal_off" | "take_over";

export type RenewalDeps = {
  store: RenewalStore;
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => number;
  flagOn: () => Promise<boolean>;
  place: (placeId: string) => Promise<RefillCheck>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  prices: () => Promise<Record<RefillTier, number>>;
  catalog: (tier: RefillTier, cents: number) => Promise<CatalogRead>;
  customer: (userId: string, email: string | null) => Promise<string>;
  missingKeyVar?: () => string;
  createTimeoutMs?: number;
};

/** The real deps: Mesita's own Stripe account (the Premier key and mode). */
export function renewalDeps(admin: SupabaseClient): RenewalDeps {
  const key = boostStripeKey();
  const money = { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
  return {
    store: renewalStore(admin),
    stripe: money.stripe,
    livemode: money.livemode,
    now: () => Date.now(),
    flagOn: () => flagOn(admin, "premier_subscriptions"),
    place: (placeId) => checkRefill(admin, placeId, 1, { upgradeOk: true }),
    seats: (placeId) => refillSeats(admin, placeId),
    prices: () => premierPackForCharge(admin),
    catalog: (tier, cents) => readCatalogPrice(admin, TIER_PRICE_KEY[tier], cents, money.livemode),
    customer: (userId, email) => ensureCustomer(admin, money.stripe!, userId, email, money.livemode),
  };
}

// ── Answers ────────────────────────────────────────────────────────────────

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

const refuse = (code: string, error: string, status: number, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, error, ...extra }, status);

const notAvailable = () => refuse("not_available", "Premier subscriptions aren't available yet.", 404);
const noSubscription = () => refuse("no_subscription", "This place has no Premier subscription.", 404);
const payerOnly = () => refuse("payer_only", "Only the guest who pays this Premier can change its renewal.", 403);
const notPayer = () =>
  refuse(
    "not_payer",
    "A guest pays this Premier, so only they can turn its renewal back on. You can take it over from its end date instead.",
    403,
  );
const takeOverScheduled = (startsAt: string | null) =>
  refuse(
    "take_over_scheduled",
    startsAt ? `The owner's Premier starts on ${longDay(startsAt)}.` : "The owner is taking over this Premier.",
    409,
    startsAt ? { starts_at: startsAt } : {},
  );
const createFailed = (flowId: string | null, retryable: boolean) =>
  refuse("checkout_create_failed", retryable ? "Couldn't open checkout. Try again in a minute." : "Stripe refused this checkout.", 502, {
    retryable,
    ...(flowId ? { flow_id: flowId } : {}),
  });

// ── Who controls renewal ───────────────────────────────────────────────────

/** The place's live owner, or null. Pure. */
export function liveOwnerOf(seats: readonly ManagerRow[], nowMs: number): string | null {
  return seats.find((s) => s.role === "owner" && isLiveManager(s, nowMs))?.consumer_id ?? null;
}

/** Pure. null when the caller may make this change: the payer turning
 *  renewal OFF, always (MESITA-6482: a cardholder can always stop future
 *  charges on their own card); otherwise the place's live owner, else
 *  (nobody owns it) the payer. Else the refusal: a payer of a claimed place
 *  turning renewal on, or anyone else on it → place_managed_by_owner; anyone
 *  but the payer on an unclaimed place → payer_only. */
export function renewalGate(
  row: Pick<SubscriptionRow, "payer_id">,
  seats: readonly ManagerRow[],
  userId: string,
  nowMs: number,
  renews: boolean,
): Response | null {
  if (!renews && row.payer_id === userId) return null;
  const owner = liveOwnerOf(seats, nowMs);
  if (owner) return owner === userId ? null : placeManagedByOwner();
  return row.payer_id === userId ? null : payerOnly();
}

/** The place's paid row and an owner's take-over, from its rows. Pure. */
export function placeState(rows: readonly SubscriptionRow[]): { live: SubscriptionRow | null; takeOver: SubscriptionRow | null } {
  return {
    live: rows.find((r) => r.status === "active" || r.status === "past_due") ?? null,
    takeOver: rows.find((r) => r.status === "scheduled") ?? rows.find((r) => r.status === "pending_scheduled") ?? null,
  };
}

function isRefusal(err: unknown): err is StripeError {
  return err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 409;
}

// ── Renewal on or off ──────────────────────────────────────────────────────

/** Stripe first, then the row from Stripe's answer. Throws on a Stripe or
 *  database failure (the caller answers). */
export async function writeRenewal(
  deps: Pick<RenewalDeps, "store" | "livemode">,
  stripe: StripeCall,
  row: SubscriptionRow,
  renews: boolean,
  idempotencyKey?: string,
): Promise<Record<string, unknown>> {
  const sub = await stripe(
    "POST",
    `subscriptions/${encodeURIComponent(row.stripe_subscription_id!)}`,
    // The renewal the webhook reads after Pro → Max is kept with it
    // (MESITA-6481): a toggle while an upgrade waits on its payment is never
    // undone by the value upgradeToMax wrote before it.
    { cancel_at_period_end: !renews, metadata: { [RENEWAL_BEFORE_UPGRADE]: renews ? "on" : "off" } },
    idempotencyKey ? { idempotencyKey } : undefined,
  );
  await deps.store.sync(row.id, stateOf(sub, { adopt: false, livemode: deps.livemode }));
  return sub;
}

// ── A first year never paid (MESITA-6491) ──────────────────────────────────

/** Stripe statuses of a subscription whose charge is failing. */
const FAILING = new Set(["past_due", "unpaid", "incomplete"]);

/** True when Stripe says this subscription's charge is failing and none of
 *  its invoices ever took money: a take-over whose first charge failed. The
 *  $0 invoice Stripe opens a trial with counts as nothing paid. A paid
 *  invoice with a total above zero counts as paid even when its
 *  `amount_paid` is 0 (settled from the customer's credit balance or out of
 *  band). A list that does not fit one page counts as paid, so a paid year
 *  is never deleted. Throws on a Stripe failure. */
export async function neverPaid(stripe: StripeCall, sub: Record<string, unknown>): Promise<boolean> {
  if (!FAILING.has(String(sub.status)) || typeof sub.id !== "string") return false;
  const list = await stripe("GET", "invoices", { subscription: sub.id, status: "paid", limit: 100 });
  if (list.has_more === true) return false;
  const invoices = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
  return !invoices.some((inv) => Number(inv.amount_paid ?? 0) > 0 || Number(inv.total ?? 0) > 0);
}

/** Cancels a never-paid subscription at Stripe now, so no retry of its
 *  unpaid invoice can charge the card (no invoice, no proration), then the
 *  row from Stripe's answer (→ canceled). Nothing was received, so nothing
 *  is refunded. Throws on a Stripe or database failure. */
export async function cancelUnpaid(
  deps: Pick<RenewalDeps, "store" | "livemode">,
  stripe: StripeCall,
  row: SubscriptionRow,
): Promise<string> {
  const path = `subscriptions/${encodeURIComponent(row.stripe_subscription_id!)}`;
  let sub: Record<string, unknown>;
  try {
    sub = await stripe("DELETE", path, { invoice_now: false, prorate: false }, { idempotencyKey: `premier-unpaid-cancel-${row.id}` });
  } catch (err) {
    // Already cancelled at Stripe: read it back and write what it says.
    if (!(err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429)) throw err;
    sub = await stripe("GET", path);
    if (stateOf(sub, { adopt: false, livemode: deps.livemode }).status !== "canceled") throw err;
  }
  const state = stateOf(sub, { adopt: false, livemode: deps.livemode });
  await deps.store.sync(row.id, state);
  await keepOtherCollection(stripe, sub, row);
  return state.status;
}

/** Stripe's cancel stops collection of every finalized invoice of the
 *  customer (MESITA-6495): the same user's other places' renewals get theirs
 *  back. The cancel already stands, so a failure here is logged, never
 *  thrown: the row is synced and the answer is the cancel's. */
async function keepOtherCollection(stripe: StripeCall, sub: Record<string, unknown>, row: SubscriptionRow): Promise<void> {
  try {
    const resumed = await resumeOtherCollection(stripe, sub.customer, row.stripe_subscription_id);
    if (resumed.length) console.log("[premier-renewal] collection_resumed", JSON.stringify({ row_id: row.id, invoices: resumed }));
  } catch (err) {
    console.error("[premier-renewal] collection_resume_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
  }
}

async function setRenewal(deps: RenewalDeps, userId: string, placeId: string, renews: boolean, door: string): Promise<Response> {
  const nowMs = deps.now();
  const { live, takeOver } = placeState(await deps.store.placeRows(placeId));
  // The payer of a take-over stops it before it bills (MESITA-6482).
  if (!renews && takeOver && takeOver.payer_id === userId) {
    if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
    return await answerTakeOverCancel(deps, deps.stripe, takeOver, door);
  }
  if (!live || !live.stripe_subscription_id) return noSubscription();
  const gate = renewalGate(live, await deps.seats(placeId), userId, nowMs, renews);
  if (gate) return gate;
  if (renews && takeOver) return takeOverScheduled(takeOver.status === "scheduled" ? live.current_period_end : null);
  // The gate let an owner through: on only for the card that is their own.
  if (renews && live.payer_id !== userId) return notPayer();
  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
  try {
    // A take-over whose first charge failed, already synced past_due
    // (MESITA-6491): Turn off cancels it now, so Stripe's retries never
    // charge a year the payer declined. A paid year only stops renewing.
    if (!renews && live.status === "past_due") {
      const now = await deps.stripe("GET", `subscriptions/${encodeURIComponent(live.stripe_subscription_id)}`);
      if (await neverPaid(deps.stripe, now)) {
        const status = await cancelUnpaid(deps, deps.stripe, live);
        console.log(`[${door}] unpaid_canceled`, JSON.stringify({ row_id: live.id, place_id: placeId, by: live.payer_id === userId ? "payer" : "owner" }));
        return json({ ok: true, renews: false, status, current_period_end: live.current_period_end, unpaid_canceled: true });
      }
    }
    const sub = await writeRenewal(deps, deps.stripe, live, renews);
    console.log(`[${door}] renewal`, JSON.stringify({ row_id: live.id, place_id: placeId, renews, by: live.payer_id === userId ? "payer" : "owner" }));
    return json({ ok: true, renews: sub.cancel_at_period_end !== true, status: live.status, current_period_end: live.current_period_end });
  } catch (err) {
    console.error(`[${door}] renewal_failed`, JSON.stringify({ row_id: live.id, error: String(err) }));
    return refuse("stripe_unavailable", "We couldn't change the renewal right now. Try again later.", 503);
  }
}

// ── Cancelling a take-over (MESITA-6482) ───────────────────────────────────

export type TakeOverCancel =
  | { outcome: "canceled"; status: string }
  | { outcome: "renewal_off"; status: string; current_period_end: string | null }
  | { outcome: "billed"; status: string }
  | { outcome: "in_progress" };

/** Pure. Stripe may still delete this subscription with nothing charged:
 *  it is `trialing` and its trial ends in the future (MESITA-6488). */
export function stillInTrial(sub: Record<string, unknown>, nowMs: number): boolean {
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
export async function cancelTakeOver(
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

async function answerTakeOverCancel(deps: RenewalDeps, stripe: StripeCall, row: SubscriptionRow, door: string): Promise<Response> {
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

// ── The owner's take-over ──────────────────────────────────────────────────

/** The take-over Checkout: the subscription Checkout with billing deferred
 *  to the payer's period end, and the payer's row named in metadata so the
 *  webhook can make sure its renewal is off. Pure. */
export function takeOverParams(base: Record<string, unknown>, trialEndSec: number, payerRowId: string): Record<string, unknown> {
  const metadata = { ...(base.metadata as Record<string, unknown>), take_over_of: payerRowId };
  const subData = base.subscription_data as Record<string, unknown>;
  return {
    ...base,
    metadata,
    subscription_data: { ...subData, metadata: { ...(subData.metadata as Record<string, unknown>), take_over_of: payerRowId }, trial_end: trialEndSec },
  };
}

async function takeOver(
  deps: RenewalDeps,
  user: Pick<AuthedUser, "id" | "email">,
  placeId: string,
  tier: RefillTier,
  returnUrl: string,
  door: string,
): Promise<Response> {
  const userId = user.id;
  const check = await deps.place(placeId);
  if (check.result !== "ok" && PLACE_REFUSALS.has(check.code ?? "")) {
    return json({ ok: false, code: check.code, error: REFILL_REFUSED[check.code!] });
  }
  const nowMs = deps.now();
  const gate = ownerGate(await deps.seats(placeId), userId, nowMs);
  if (gate) return gate;

  const { live, takeOver: open } = placeState(await deps.store.placeRows(placeId));
  if (!live || !live.stripe_subscription_id) return noSubscription();
  // The payer became the owner: nothing to take over, control is theirs.
  if (live.payer_id === userId) {
    return refuse("take_over_not_needed", "You already pay for this Premier; turn its renewal on or off here.", 409);
  }
  if (open?.status === "scheduled") return takeOverScheduled(live.current_period_end);
  const endMs = live.current_period_end ? Date.parse(live.current_period_end) : NaN;
  if (!Number.isFinite(endMs) || endMs - nowMs < TAKE_OVER_MIN_MS) {
    return refuse(
      "take_over_too_late",
      "This Premier year ends in less than two days. Turn its renewal off and subscribe once it ends.",
      409,
      live.current_period_end ? { ends_at: live.current_period_end } : {},
    );
  }
  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
  const stripe = deps.stripe;

  // An open take-over: the same tier's Checkout is answered again; any other
  // is closed and this one goes on.
  if (open) {
    const resumed = await settleOpenTakeOver(deps, stripe, open, userId, tier);
    if (resumed) return resumed;
  }

  let pack: Record<RefillTier, number>;
  try {
    pack = await deps.prices();
  } catch {
    return json(PRICES_UNREADABLE, 503);
  }
  let read: CatalogRead | null = null;
  try {
    read = await deps.catalog(tier, pack[tier]);
  } catch (err) {
    console.warn(`[${door}] catalog_price_missing`, JSON.stringify({ price_key: TIER_PRICE_KEY[tier], why: "read_failed", error: String(err) }));
  }
  const line = subscriptionLine(read, tier, pack[tier]);
  const customer = await deps.customer(userId, user.email ?? null);

  // The payer's renewal goes off first: the year they paid runs to its end,
  // and no second year is billed under the owner's.
  if (!live.cancel_at_period_end) {
    try {
      await writeRenewal(deps, stripe, live, false, `premier-take-over-${live.id}`);
    } catch (err) {
      console.error(`[${door}] payer_renewal_off_failed`, JSON.stringify({ row_id: live.id, error: String(err) }));
      return createFailed(null, true);
    }
  }

  const expiresAtSec = Math.floor(nowMs / 1000) + CHECKOUT_TTL_SEC;
  const expiresAt = new Date(expiresAtSec * 1000).toISOString();
  const inserted = await deps.store.insertTakeOver({ placeId, payerId: userId, tier, flowId: crypto.randomUUID(), expiresAt, livemode: deps.livemode });
  if (!inserted.ok) return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
  const row = inserted.row;
  const params = takeOverParams(
    subscriptionCheckoutParams({ customer, row, payerId: userId, placeName: check.name ?? "Mesita place", returnUrl, expiresAtSec, line }),
    Math.floor(endMs / 1000),
    live.id,
  );

  let session: Record<string, unknown>;
  try {
    session = await stripe("POST", "checkout/sessions", params, {
      idempotencyKey: row.id,
      signal: AbortSignal.timeout(deps.createTimeoutMs ?? CREATE_TIMEOUT_MS),
    });
  } catch (err) {
    if (isRefusal(err)) {
      await deps.store.expire(row.id, null);
      console.error(`[${door}] take_over_refused`, JSON.stringify({ flow_id: row.flow_id, status: err.httpStatus, code: err.code }));
      return createFailed(row.flow_id, err.httpStatus === 429);
    }
    // No verdict: the row stays pending_scheduled; the cron net finds its
    // session by flow_id once its expiry passes, or the next press does.
    console.error(`[${door}] take_over_unknown`, JSON.stringify({ flow_id: row.flow_id, error: String(err) }));
    return createFailed(row.flow_id, true);
  }
  const sessionId = String(session.id ?? "");
  if (!(await deps.store.setTakeOverSession(row.id, sessionId))) {
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error(`[${door}] expire_failed`, JSON.stringify({ session_id: sessionId, error: String(err) }));
    }
    return createFailed(row.flow_id, true);
  }
  console.log(`[${door}] take_over`, JSON.stringify({ row_id: row.id, place_id: placeId, tier, payer_row_id: live.id, starts_at: live.current_period_end }));
  return json({ ok: true, url: session.url, mode: "subscription", flow_id: row.flow_id, expires_at: expiresAt, starts_at: live.current_period_end });
}

/** An open take-over Checkout: answered again when it is the caller's for
 *  the same tier, else closed and its row deleted (null: go on). A Checkout
 *  already paid is the webhook's: 409 take_over_scheduled. */
async function settleOpenTakeOver(
  deps: RenewalDeps,
  stripe: StripeCall,
  open: SubscriptionRow,
  userId: string,
  tier: RefillTier,
): Promise<Response | null> {
  if (open.stripe_checkout_session_id) {
    let session: Record<string, unknown> | null = null;
    try {
      session = await stripe("GET", `checkout/sessions/${encodeURIComponent(open.stripe_checkout_session_id)}`);
    } catch (err) {
      if (!(err instanceof StripeError && err.httpStatus === 404)) throw err;
    }
    if (session?.status === "complete") return takeOverScheduled(null);
    const expiresMs = typeof session?.expires_at === "number" ? session.expires_at * 1000 : 0;
    if (session?.status === "open" && expiresMs > deps.now()) {
      if (open.payer_id === userId && open.tier === tier && typeof session.url === "string") {
        return json({ ok: true, url: session.url, mode: "subscription", flow_id: open.flow_id, expires_at: open.expires_at, resumed: true });
      }
      try {
        await stripe("POST", `checkout/sessions/${encodeURIComponent(open.stripe_checkout_session_id)}/expire`);
      } catch {
        return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
      }
    }
  } else if (deps.now() - Date.parse(open.created_at) < 2 * 60 * 1000) {
    // Opened a moment ago and Stripe has not answered yet.
    return refuse("in_progress", "A take-over checkout for this place is already open. Try again in a minute.", 409);
  }
  await deps.store.expire(open.id, open.stripe_checkout_session_id);
  return null;
}

// ── The door ───────────────────────────────────────────────────────────────

/** Body: { place_id, action: renewal_on | renewal_off | take_over, tier?
 *  (take_over: 1 Pro | 2 Max), return_url? (take_over) }. */
export async function handleRenewal(
  deps: RenewalDeps,
  user: Pick<AuthedUser, "id" | "email">,
  body: Record<string, unknown>,
  door: string,
): Promise<Response> {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return refuse("place_invalid", "place_id must be a Mesita place id", 400);
  const action = body.action;
  if (action !== "renewal_on" && action !== "renewal_off" && action !== "take_over") {
    return refuse("action_invalid", "action must be renewal_on, renewal_off or take_over", 400);
  }
  if (!(await deps.flagOn())) return notAvailable();
  if (action !== "take_over") return await setRenewal(deps, user.id, placeId, action === "renewal_on", door);

  const tier = Number(body.tier);
  if (tier !== 1 && tier !== 2) return refuse("tier_invalid", "tier must be 1 (Pro) or 2 (Max)", 400);
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return refuse("return_url_invalid", "return_url is not a Mesita address", 400);
  }
  return await takeOver(deps, user, placeId, tier, returnUrl, door);
}

