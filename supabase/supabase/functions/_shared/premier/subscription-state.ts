// Premier subscriptions: reading Stripe's shapes (MESITA-6463). Split from
// subscription-events.ts (MESITA-7048): the metadata, tier, status and period
// of a subscription read back, the state premier_subscription_sync takes, an
// invoice's subscription and Premier part, and the event answers.

import { type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { isUuid } from "../places/place-id.ts";
import type { StripeState, SubscriptionRow } from "./premier-subscriptions.ts";
import { PREMIER_SUBSCRIPTION_KIND } from "./subscription-checkout.ts";

export type Obj = Record<string, unknown>;

// ── Reading Stripe's shapes ────────────────────────────────────────────────

export function metaOf(obj: unknown): Obj {
  return ((obj as Obj | null | undefined)?.metadata ?? {}) as Obj;
}

export function isPremierMeta(meta: Obj): boolean {
  return meta.mesita_kind === PREMIER_SUBSCRIPTION_KIND;
}

const PRODUCT_TIER: Record<string, 1 | 2> = { mesita_premier_pro: 1, mesita_premier_max: 2 };
const LOOKUP_TIER: Record<string, 1 | 2> = { mesita_premier_pro_year: 1, mesita_premier_max_year: 2 };

function firstItem(sub: Obj): Obj | null {
  const data = ((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Obj[];
  return data[0] ?? null;
}

/** The tier the subscription charges now: its item's catalog Product (or
 *  Price lookup_key); a line made inline (no catalog Price yet) falls back to
 *  the tier the Checkout wrote in metadata. A Pro → Max still pending payment
 *  has not changed the item, so it still reads Pro. */
function tierOfSubscription(sub: Obj): 1 | 2 | null {
  const price = (firstItem(sub)?.price ?? null) as Obj | null;
  const product = stripeObjectId(price?.product);
  if (product && PRODUCT_TIER[product]) return PRODUCT_TIER[product];
  const lookup = typeof price?.lookup_key === "string" ? price.lookup_key : "";
  if (LOOKUP_TIER[lookup]) return LOOKUP_TIER[lookup];
  const t = Number(metaOf(sub).tier);
  return t === 1 || t === 2 ? t : null;
}

/** Stripe's status → ours. `trialing` is an owner's take-over that has not
 *  started billing (scheduled); `unpaid` holds the tier like past_due (Stripe
 *  dunning is set to cancel, so it should not happen); `incomplete` is none
 *  of ours yet. */
export function statusOf(stripeStatus: unknown): StripeState["status"] {
  switch (stripeStatus) {
    case "active":
      return "active";
    case "trialing":
      return "scheduled";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "keep";
  }
}

function isoOf(sec: unknown): string | null {
  return typeof sec === "number" && Number.isFinite(sec) ? new Date(sec * 1000).toISOString() : null;
}

/** What premier_subscription_sync takes, from a subscription read back. The
 *  period lives on the item on this API version (items[].current_period_end),
 *  on the subscription before it. */
export function stateOf(sub: Obj, opts: { sessionId?: string | null; adopt: boolean; livemode: boolean; status?: StripeState["status"] }): StripeState {
  const meta = metaOf(sub);
  const item = firstItem(sub);
  const status = opts.status ?? statusOf(sub.status);
  const starts = sub.status === "trialing" ? isoOf(sub.trial_end) : isoOf(item?.current_period_start ?? sub.current_period_start);
  return {
    subscription_id: stripeObjectId(sub.id),
    session_id: opts.sessionId ?? null,
    status,
    tier: tierOfSubscription(sub),
    starts_at: starts,
    current_period_end: isoOf(item?.current_period_end ?? sub.current_period_end),
    cancel_at_period_end: sub.cancel_at_period_end === true,
    place_id: isUuid(meta.place_id) ? meta.place_id : null,
    payer_id: isUuid(meta.payer_id) ? meta.payer_id : null,
    livemode: opts.livemode,
    adopt: opts.adopt,
  };
}

/** The metadata names another place or payer than our row. */
export function mismatch(row: SubscriptionRow, meta: Obj): boolean {
  const place = typeof meta.place_id === "string" && meta.place_id ? meta.place_id : null;
  const payer = typeof meta.payer_id === "string" && meta.payer_id ? meta.payer_id : null;
  return (place !== null && place !== row.place_id) || (payer !== null && row.payer_id !== null && payer !== row.payer_id);
}

// ── Answers ────────────────────────────────────────────────────────────────

export function ok(body: Obj): EventAnswer {
  return { status: 200, body: { ok: true, kind: PREMIER_SUBSCRIPTION_KIND, ...body } };
}

/** A 200 the receiver records on the event row (error_code, error_detail). */
export function noted(code: string, detail: Obj, extra: Obj = {}): EventAnswer {
  console.error(`[premier-subscription] ${code}`, JSON.stringify(detail));
  return ok({ outcome: code, error_code: code, error_detail: JSON.stringify(detail).slice(0, 1000), ...extra });
}

/** A charge's invoice and subscription, read through invoice_payments (the
 *  charge carries neither on this API version). null: not an invoice's. */
export async function invoiceOfPayment(stripe: StripeCall, pi: string): Promise<{ invoice: Obj; subscriptionId: string } | null> {
  const list = await stripe("GET", "invoice_payments", { payment: { type: "payment_intent", payment_intent: pi }, limit: 1 });
  const invoiceId = stripeObjectId(((list.data ?? []) as Obj[])[0]?.invoice);
  if (!invoiceId) return null;
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  const subscriptionId = subscriptionOfInvoice(invoice);
  return subscriptionId ? { invoice, subscriptionId } : null;
}

/** invoice.parent.subscription_details.subscription (invoice.subscription
 *  before this API version). */
export function subscriptionOfInvoice(invoice: Obj): string | null {
  const details = ((invoice.parent as Obj | undefined)?.subscription_details ?? null) as Obj | null;
  return stripeObjectId(details?.subscription) ?? stripeObjectId(invoice.subscription);
}

export function subscriptionMetaOfInvoice(invoice: Obj): Obj {
  const details = ((invoice.parent as Obj | undefined)?.subscription_details ?? null) as Obj | null;
  return (details?.metadata ?? (invoice.subscription_details as Obj | undefined)?.metadata ?? {}) as Obj;
}

/** The Premier part of an invoice: its subscription lines (a combined add
 *  invoice also carries the one-time US$10 line, which is not Premier). */
export function premierCentsOf(invoice: Obj): number {
  const lines = ((invoice.lines as { data?: unknown[] } | undefined)?.data ?? []) as Obj[];
  let cents = 0;
  for (const line of lines) {
    const parentType = (line.parent as Obj | undefined)?.type;
    if (parentType === "subscription_item_details" || line.type === "subscription") cents += Number(line.amount ?? 0);
  }
  if (cents > 0) return cents;
  return Number(invoice.amount_paid ?? invoice.total ?? 0);
}

/** The Pro → Max proration invoice (upgradeToMax's always_invoice). */
export function isUpgradeInvoice(invoice: Obj): boolean {
  return invoice.billing_reason === "subscription_update";
}
