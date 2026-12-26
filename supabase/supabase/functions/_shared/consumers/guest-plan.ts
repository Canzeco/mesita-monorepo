// The guest Plan: Free, or Mesita One (Pro in code, 'premium' in the row) at
// PRO_PRICE_CENTS a month. Mesita One is off (MESITA_ONE_ON in the phone app's
// reserve-plan.ts), and the Plan does not set the reservation cap: every guest
// has the one monthly number on Admin › Settings › Reservations (app_limits),
// or their own override (reservations/reservation-cap.ts).
//
// Pro is a monthly Stripe subscription on Mesita's own account, in Premier's
// universe (STRIPE_MODE via boostStripeKey; test until Pato flips it), on the
// guest's consumer_stripe_customers customer. There is no webhook (the EF name is the
// ACL): the subscription is read back from Stripe
//   · on Checkout's return (consumer-plan-get with session_id),
//   · when consumer-plan-get opens with a subscription on file (its light
//     read only once the paid period is over),
//   · when the guest buys or cancels (consumer-plan-start, consumer-plan-cancel),
// and that read is written to consumers.plan + plan_* columns. A renewal
// therefore lands the first time any of those runs after Stripe charges.
//
// consumers.plan = 'premium' with no subscription is an operator's grant,
// written in the database by hand (the admin console only shows the plan):
// it never lapses here.

import { CHECKOUT_IMAGE } from "../integrations/stripe/checkout-look.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { type ConsumerPlanPatch, PLAN_COLUMNS, writeConsumerPlan } from "./consumer-doc.ts";
import { resumeOtherCollection } from "../premier/keep-collection.ts";

/** Pro's price: $1.00 a month (MESITA-5135, Pato: "make the plan $1/month
 *  not $3"; $3.00 under MESITA-5022, $1.00 under MESITA-3881, $2.00 under
 *  MESITA-3870). Existing subscribers keep what Stripe already bills them. */
export const PRO_PRICE_CENTS = 100;
export const PRO_CURRENCY = "usd";

/** The consumers columns this module reads: the one list, kept beside the
 *  plan's writer (consumer-doc.ts). */
export { PLAN_COLUMNS };

export type PlanRow = {
  plan?: unknown;
  reservation_cap_override?: unknown;
  plan_stripe_subscription?: unknown;
  plan_livemode?: unknown;
  plan_paid_until?: unknown;
  plan_cancel_at_period_end?: unknown;
};

/** True when a stored subscription still pays for Pro at `now`. */
function paidThrough(row: PlanRow | null | undefined, now: number, livemode: boolean): boolean {
  if (!row || typeof row.plan_stripe_subscription !== "string" || row.plan_stripe_subscription === "") return false;
  if (row.plan_livemode !== livemode) return false;
  const until = typeof row.plan_paid_until === "string" ? Date.parse(row.plan_paid_until) : NaN;
  return Number.isFinite(until) && until > now;
}

/** The plan that applies at `now`: 'premium' when an operator granted it (no
 *  subscription) or a subscription of this universe has paid past `now`;
 *  otherwise 'free'. */
export function effectivePlan(row: PlanRow | null | undefined, now: number, livemode: boolean): "free" | "premium" {
  if (!row || row.plan !== "premium") return "free";
  const sub = row.plan_stripe_subscription;
  if (typeof sub !== "string" || sub === "") return "premium";
  return paidThrough(row, now, livemode) ? "premium" : "free";
}

/** True when the row says Pro by subscription but the paid period is over (or
 *  in another universe): worth one read from Stripe before refusing. */
export function needsRefresh(row: PlanRow | null | undefined, now: number, livemode: boolean): boolean {
  if (!row || row.plan !== "premium") return false;
  const sub = row.plan_stripe_subscription;
  return typeof sub === "string" && sub !== "" && row.plan_livemode === livemode && !paidThrough(row, now, livemode);
}

/** What a Stripe subscription object means for the plan. */
type SubscriptionRead = {
  /** Pro is paid now. */
  active: boolean;
  /** The end of the paid period (ISO), or null. */
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  /** The subscription is over for good; forget it. */
  ended: boolean;
};

const ACTIVE = new Set(["active", "trialing"]);
const ENDED = new Set(["canceled", "incomplete_expired", "unpaid"]);
// A close ends more than the plan reads as over: "unpaid" is over for the plan
// but Stripe keeps the subscription and it can still invoice, so an account
// close cancels it (MESITA-6226).
const CLOSE_OVER = new Set(["canceled", "incomplete_expired"]);

/** Reads a subscription object. The period end lives on the subscription in
 *  older API versions and on its first item in newer ones; both are read. */
export function readSubscription(sub: Record<string, unknown>, now: number): SubscriptionRead {
  const status = String(sub.status ?? "");
  const items = (sub.items as { data?: Array<Record<string, unknown>> } | undefined)?.data ?? [];
  const endSec = typeof sub.current_period_end === "number"
    ? sub.current_period_end
    : typeof items[0]?.current_period_end === "number"
    ? items[0].current_period_end as number
    : null;
  const paidUntil = endSec ? new Date(endSec * 1000).toISOString() : null;
  const active = ACTIVE.has(status) && endSec !== null && endSec * 1000 > now;
  return {
    active,
    paidUntil,
    cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    ended: ENDED.has(status),
  };
}

/** The consumers patch a subscription read writes. */
export function planPatch(
  subscriptionId: string,
  livemode: boolean,
  read: SubscriptionRead,
): ConsumerPlanPatch {
  if (read.ended) {
    return {
      plan: "free",
      plan_stripe_subscription: null,
      plan_livemode: null,
      plan_paid_until: null,
      plan_cancel_at_period_end: false,
    };
  }
  return {
    plan: read.active ? "premium" : "free",
    plan_stripe_subscription: subscriptionId,
    plan_livemode: livemode,
    plan_paid_until: read.paidUntil,
    plan_cancel_at_period_end: read.cancelAtPeriodEnd,
  };
}

/** Reads the subscription from Stripe and writes what it says. Returns the
 *  fresh row's plan fields. Throws on a Stripe or database failure. */
export async function syncPlan(
  admin: SupabaseClient,
  stripe: StripeCall,
  consumerId: string,
  subscriptionId: string,
  livemode: boolean,
): Promise<PlanRow> {
  const sub = await stripe("GET", `subscriptions/${encodeURIComponent(subscriptionId)}`);
  const patch = planPatch(subscriptionId, livemode, readSubscription(sub, Date.now()));
  // Plan is outside the patch door; writeConsumerPlan (consumer-doc.ts) is its
  // one Stripe writer, a plain UPDATE of a live account (MESITA-5454).
  const r = await writeConsumerPlan(admin, consumerId, patch);
  if (!r.ok) throw new Error(`plan_write: ${r.error}`);
  const row = r.row;
  if (!row) throw new Error("plan_write: no consumer row");
  return row as PlanRow;
}

/** Checkout's return: the session must be this guest's Pro Checkout, complete,
 *  with a subscription. Returns the subscription id, or null. */
export function subscriptionOfSession(session: Record<string, unknown>, consumerId: string): string | null {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  if (session.mode !== "subscription") return null;
  if (session.client_reference_id !== consumerId || meta.mesita_kind !== "guest_plan") return null;
  if (session.status !== "complete") return null;
  const sub = session.subscription;
  if (typeof sub === "string" && sub !== "") return sub;
  if (sub && typeof sub === "object" && typeof (sub as { id?: unknown }).id === "string") {
    return (sub as { id: string }).id;
  }
  return null;
}

/** True for a Stripe object (Checkout session or subscription) that is this
 *  guest's Pro, by the metadata planCheckoutParams writes on both. The
 *  customer also pays Premier, so the customer alone never decides. */
function isGuestPlan(obj: Record<string, unknown>, consumerId: string): boolean {
  const meta = (obj.metadata ?? {}) as Record<string, unknown>;
  return meta.mesita_kind === "guest_plan" && meta.consumer_id === consumerId;
}

/** A read subscription may be written to the row only when it is the one on
 *  file, it pays now, or the row holds nothing it would undo: an old return
 *  link must never replace a paid Pro or an operator's grant. */
export function mayAdopt(row: PlanRow, subscriptionId: string, read: SubscriptionRead): boolean {
  if (row.plan_stripe_subscription === subscriptionId || read.active) return true;
  return !read.ended && !row.plan_stripe_subscription && row.plan !== "premium";
}

/** What Checkout's return means (MESITA-4915). `pending` only for the guest's
 *  own session while it can still be paid; `failed` is terminal, and the app
 *  forgets the id. `sub` is the session's subscription as Stripe has it now,
 *  null when the session has none. */
export function sessionOutcome(
  session: Record<string, unknown>,
  consumerId: string,
  sub: Record<string, unknown> | null,
  now: number,
): "paid" | "pending" | "failed" {
  if (session.mode !== "subscription" || session.client_reference_id !== consumerId) return "failed";
  if (!isGuestPlan(session, consumerId)) return "failed";
  if (session.status === "open") return "pending";
  if (session.status !== "complete") return "failed";
  if (!sub) return session.payment_status === "unpaid" ? "pending" : "failed";
  if (readSubscription(sub, now).active) return "paid";
  return sub.status === "incomplete" ? "pending" : "failed";
}

/** The guest's Pro subscription that is not over: a paying one first, then one
 *  whose invoice can still be paid; null when Checkout may open. */
export function blockingSubscription(
  subs: Array<Record<string, unknown>>,
  consumerId: string,
  now: number,
): { id: string; active: boolean; payUrl: string | null } | null {
  const live = subs.filter((s) => typeof s.id === "string" && isGuestPlan(s, consumerId) && !ENDED.has(String(s.status ?? "")));
  const pick = live.find((s) => readSubscription(s, now).active) ?? live[0];
  if (!pick) return null;
  const invoice = (pick.latest_invoice && typeof pick.latest_invoice === "object" ? pick.latest_invoice : {}) as Record<string, unknown>;
  return {
    id: pick.id as string,
    active: readSubscription(pick, now).active,
    payUrl: invoice.status === "open" && typeof invoice.hosted_invoice_url === "string" ? invoice.hosted_invoice_url : null,
  };
}

/** Closes the guest's open Pro Checkouts, so none can be paid later, then
 *  reads the customer's subscriptions from Stripe. In that order: a Checkout
 *  paid in between shows up as a subscription. Throws when Stripe fails. */
async function closeCheckoutsThenReadSubscriptions(
  stripe: StripeCall,
  customer: string,
  consumerId: string,
): Promise<Array<Record<string, unknown>>> {
  const open = await stripe("GET", "checkout/sessions", { customer, status: "open", limit: 100 });
  for (const s of (open.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof s.id !== "string" || !isGuestPlan(s, consumerId)) continue;
    await stripe("POST", `checkout/sessions/${encodeURIComponent(s.id)}/expire`);
  }
  const subs = await stripe("GET", "subscriptions", {
    customer,
    status: "all",
    limit: 100,
    expand: ["data.latest_invoice"],
  });
  return (subs.data ?? []) as Array<Record<string, unknown>>;
}

/** Before a new Checkout: two tabs cannot both pay, and a Pro not over blocks
 *  a second one. Throws when Stripe fails; nothing is sold then. */
export async function findBlockingSubscription(
  stripe: StripeCall,
  customer: string,
  consumerId: string,
): Promise<ReturnType<typeof blockingSubscription>> {
  const subs = await closeCheckoutsThenReadSubscriptions(stripe, customer, consumerId);
  return blockingSubscription(subs, consumerId, Date.now());
}

/** A Stripe client for one universe, or null when that universe's key is not
 *  set (secretKeyFor in stripe.ts). */
export type StripeFor = (livemode: boolean) => StripeCall | null;

export type EndPlanResult =
  | { ok: true; ended: string[] }
  | { ok: false; status: 500 | 502 | 503; code: string; error: string };

/** Ends one subscription now. A cancel that fails is read back: a
 *  subscription already over (another close got there first, or it lapsed)
 *  counts as ended. Returns true when this call ended it; throws when it may
 *  still bill.
 *
 *  Every cancel is followed by resumeOtherCollection (MESITA-6498,
 *  keep-collection.ts): Stripe's cancel stops automatic collection of every
 *  open invoice of the customer, so each open invoice of ANOTHER
 *  subscription of the same customer that is still being collected (active,
 *  past_due or trialing) gets its automatic collection back. Premier is not
 *  among them: it is one Checkout payment, with no subscription, no invoice
 *  and no renewal. Best effort: a failure is logged and the cancel still
 *  counts. */
async function endSubscription(stripe: StripeCall, id: string): Promise<boolean> {
  const path = `subscriptions/${encodeURIComponent(id)}`;
  try {
    const sub = await stripe("DELETE", path, undefined, { idempotencyKey: `guest-plan-end-${id}` });
    await keepOtherCollection(stripe, sub, id);
    return true;
  } catch (err) {
    if (err instanceof StripeError && err.code === "resource_missing") return false;
    const sub = await stripe("GET", path);
    if (CLOSE_OVER.has(String(sub.status ?? ""))) return false;
    throw err;
  }
}

/** After `id` was cancelled: the customer's other live subscriptions' open
 *  invoices get automatic collection back. Never throws. */
async function keepOtherCollection(stripe: StripeCall, sub: Record<string, unknown>, id: string): Promise<void> {
  try {
    const resumed = await resumeOtherCollection(stripe, sub.customer, id);
    if (resumed.length) console.log("[guest-plan] collection_resumed", JSON.stringify({ subscription: id, invoices: resumed }));
  } catch (err) {
    console.error("[guest-plan] collection_resume_failed", JSON.stringify({ subscription: id, error: String(err) }));
  }
}

/** Closing an account ends Mesita One at Stripe first (MESITA-5976): a closed
 *  guest is never billed again. Ends the subscription on file, with the key of
 *  the universe it was sold in (plan_livemode), and every Pro subscription not
 *  over on the guest's Stripe customers, after closing their open Pro
 *  Checkouts. Anything not ended refuses the close: 503 when the key of the
 *  subscription on file is not set, 502 when Stripe fails. Pro is cancelled
 *  now, not at the period's end: the account it pays for is gone. */
export async function endGuestPlan(
  admin: SupabaseClient,
  consumerId: string,
  stripeFor: StripeFor,
): Promise<EndPlanResult> {
  const plan = await admin.from("consumers").select(PLAN_COLUMNS).eq("id", consumerId).maybeSingle();
  if (plan.error) return { ok: false, status: 500, code: "plan_read", error: `plan_read: ${plan.error.message}` };
  const customers = await admin
    .from("consumer_stripe_customers")
    .select("livemode, stripe_customer")
    .eq("consumer_id", consumerId);
  if (customers.error) {
    return { ok: false, status: 500, code: "customer_read", error: `customer_read: ${customers.error.message}` };
  }

  const row = (plan.data ?? null) as PlanRow | null;
  const onFile = typeof row?.plan_stripe_subscription === "string" && row.plan_stripe_subscription !== ""
    ? { id: row.plan_stripe_subscription, livemode: row.plan_livemode === true }
    : null;
  const onFileStripe = onFile ? stripeFor(onFile.livemode) : null;
  if (onFile && !onFileStripe) {
    return {
      ok: false,
      status: 503,
      code: "stripe_unavailable",
      error: "We couldn't cancel your Mesita One right now, so your account is still open. Try again later.",
    };
  }

  const ended: string[] = [];
  try {
    const targets = new Map<string, StripeCall>();
    if (onFile && onFileStripe) targets.set(onFile.id, onFileStripe);
    for (const c of (customers.data ?? []) as Array<{ livemode: boolean; stripe_customer: string }>) {
      // A universe without a key holds nothing this close can reach; the
      // subscription on file (the one Pro the guest sees) was checked above.
      const stripe = stripeFor(c.livemode === true);
      if (!stripe || typeof c.stripe_customer !== "string") continue;
      const subs = await closeCheckoutsThenReadSubscriptions(stripe, c.stripe_customer, consumerId);
      for (const s of subs) {
        if (typeof s.id !== "string" || !isGuestPlan(s, consumerId) || CLOSE_OVER.has(String(s.status ?? ""))) continue;
        targets.set(s.id, stripe);
      }
    }
    for (const [id, stripe] of targets) {
      if (await endSubscription(stripe, id)) ended.push(id);
    }
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error(
      "[consumer-account-delete] plan_cancel_failed",
      JSON.stringify({ request_id: requestId, consumer_id: consumerId, ended, error: String(err) }),
    );
    return {
      ok: false,
      status: 502,
      code: "plan_cancel_failed",
      error: "We couldn't cancel your Mesita One, so your account is still open. Try again.",
    };
  }

  if (onFile) {
    // The row stops saying Pro. Best effort: the close goes on either way, and
    // any later read of the subscription writes the same.
    const r = await writeConsumerPlan(admin, consumerId, planPatch(onFile.id, onFile.livemode, {
      active: false,
      paidUntil: null,
      cancelAtPeriodEnd: false,
      ended: true,
    }));
    if (!r.ok) console.error(`[consumer-account-delete] plan row of ${consumerId} stays: ${r.error}`);
  }
  return { ok: true, ended };
}

/** Checkout lives 30 minutes: a stale tab cannot pay later. */
const CHECKOUT_TTL_SEC = 30 * 60;

/** The Pro Checkout: a $1/month subscription, card only. Returns to
 *  `returnUrl` with `plan={CHECKOUT_SESSION_ID}`. */
export function planCheckoutParams(args: {
  customer: string;
  consumerId: string;
  returnUrl: string;
  nowSec: number;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const metadata = { mesita_kind: "guest_plan", consumer_id: args.consumerId, plan: "premium" };
  return {
    mode: "subscription",
    payment_method_types: ["card"],
    customer: args.customer,
    client_reference_id: args.consumerId,
    success_url: `${args.returnUrl}${sep}plan={CHECKOUT_SESSION_ID}`,
    cancel_url: args.returnUrl,
    expires_at: args.nowSec + CHECKOUT_TTL_SEC,
    metadata,
    subscription_data: { metadata },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: PRO_CURRENCY,
        unit_amount: PRO_PRICE_CENTS,
        recurring: { interval: "month" },
        product_data: { name: "Mesita One", images: [CHECKOUT_IMAGE] },
      },
    }],
  };
}

/** How many of this month's reservations the guest has used: the month is
 *  Mexico City's (MESITA-3626), and every request and every change counts;
 *  only test tickets stay out (MESITA-7158, MESITA-7258). The database's own
 *  count, the one the booking and the change are refused by. */
export async function reservationsThisMonth(
  admin: SupabaseClient,
  consumerId: string,
  monthStartIso: string,
): Promise<number> {
  const { data, error } = await admin.rpc("reservation_month_used", { p_consumer_id: consumerId, p_month_start: monthStartIso });
  if (error) throw new Error(`reservation_month_used: ${error.message}`);
  return typeof data === "number" ? data : 0;
}
