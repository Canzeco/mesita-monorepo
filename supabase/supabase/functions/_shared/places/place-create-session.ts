// The paid add's Stripe Checkout (MESITA-5180, MESITA-7025 split it out of
// place-create-payment.ts): the session's parameters, the idempotency keys of
// every Stripe call a row makes, and what a session says about its row.

import { type CatalogPrice, planCheckoutMetadata } from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC } from "../premier/boost.ts";
import { toStripeAmount } from "../wallet/money.ts";
import { type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { refillLabel, refillPerk } from "../premier/premier-purchase.ts";
import { PREMIER_SUBSCRIPTION_KIND } from "../premier/subscription-checkout.ts";
import { isSubscriptionRow, PLACE_CREATE_CURRENCY, type PlaceCreateRow } from "./place-create-row.ts";

// ── Checkout ─────────────────────────────────────────────────────────────

/** Where Stripe sends the guest back: `?place_create=<row>` (and `&cancel=1`). */
export function returnUrls(returnUrl: string, rowId: string): { success: string; cancel: string } {
  const sep = returnUrl.includes("?") ? "&" : "?";
  const success = `${returnUrl}${sep}place_create=${encodeURIComponent(rowId)}`;
  return { success, cancel: `${success}&cancel=1` };
}

/** Stripe's line, in the guest's words: "Create {name} on Mesita"
 *  (MESITA-6742, Pato: "word add was deprecated, now use Create"). */
function checkoutLineName(name: string | null): string {
  const n = (name ?? "").trim();
  return (n ? `Create ${n} on Mesita` : "Create a place on Mesita").slice(0, 250);
}

/** The session's own expiry, fixed by the row so a retried create with the
 *  same idempotency key sends the same parameters. */
export function sessionExpiresSec(row: Pick<PlaceCreateRow, "created_at">): number {
  return Math.floor(Date.parse(row.created_at) / 1000) + CHECKOUT_TTL_SEC;
}

export const checkoutKey = (rowId: string) => `place-create-checkout-${rowId}`;
export const refundKey = (rowId: string) => `place-create-refund-${rowId}`;
/** MESITA-6577: the one-use coupon that takes a code's discount off a
 *  subscription add's first invoice. */
export const couponKey = (rowId: string) => `place-create-coupon-${rowId}`;
/** The plan's part only, after premier_add_days refused (MESITA-5712). */
export const planRefundKey = (rowId: string) => `place-create-plan-refund-${rowId}`;
/** premier_add_days's request id: the plan lands once per row. */
export const planRequestId = (rowId: string) => `place_create:${rowId}`;

/** Stripe's plan line: "Mesita Pro · Shows up higher · one year". */
function checkoutPlanLineName(tier: 1 | 2): string {
  return `${refillLabel(tier)} · ${refillPerk(tier)} · one year`;
}

/** The line's picture on Stripe's page (Pato, 2026-11-29, MESITA-5203: "add
 *  a color or image or something"): Mesita's app icon, a PNG mesita.ai
 *  serves. Not the place's Google photo: Google wants its author shown next
 *  to it, and Stripe's line has no room for that. */
const PLACE_CREATE_CHECKOUT_IMAGE = "https://mesita.ai/apple-icon";

export function placeCreateCheckoutParams(args: {
  /** The payer's Stripe Customer; null for an anonymous add (MESITA-6612):
   *  Checkout then names no customer. */
  customer: string | null;
  row: PlaceCreateRow;
  returnUrl: string;
  /** MESITA-6460: the stored Stripe Price of "Mesita Standard" (Admin ›
   *  Pricing's save made it). The place line charges that Price when the
   *  row's place part is its amount; a discounted or older part charges its
   *  own amount on the same Product. Absent: the line names itself (rows and
   *  tests from before the catalog). */
  standard?: CatalogPrice;
  /** MESITA-6466: a subscription row's yearly line (subscriptionLine: the
   *  stored yearly Premier Price, or recurring price_data). Absent on a
   *  subscription row: recurring price_data at the row's plan amount. */
  planLine?: Record<string, unknown>;
  /** MESITA-6577: a subscription row with a partner code. `list` is the two
   *  parts at their list prices (they add up to the row's list_amount_cents)
   *  and `coupon` the duration-once coupon for the row's discount: the lines
   *  charge the list prices, the coupon takes the discount off the first
   *  invoice, and the yearly price renews in full. Required for such a row. */
  discount?: { list: { placeCents: number; planCents: number }; coupon: string };
}): Record<string, unknown> {
  const { row, standard } = args;
  const codedSubscription = isSubscriptionRow(row) && !!row.partner_code;
  if (codedSubscription) {
    const d = args.discount;
    if (!d || d.list.placeCents + d.list.planCents !== row.list_amount_cents) {
      throw new Error("place_create: a subscription with a code needs its list parts and coupon");
    }
  }
  const urls = returnUrls(args.returnUrl, row.id);
  const plan = row.plan_tier ?? 0;
  const metadata: Record<string, string> = {
    // The plan's shared keys (MESITA-6460): place_id is the row until the place exists.
    ...planCheckoutMetadata({ kind: "place_create", placeId: row.id, payerId: row.consumer_id ?? "", flowId: row.funnel_flow_id ?? null }),
    row_id: row.id,
    google_place_id: row.google_place_id,
  };
  // An anonymous row names no payer (MESITA-6612): Stripe metadata is strings,
  // so the keys are left out, never sent empty.
  if (row.consumer_id) metadata.consumer_id = row.consumer_id;
  else delete metadata.payer_id;
  const customer = args.customer ? { customer: args.customer } : {};
  // The code rides on the session so settle can match it (MESITA-5752).
  if (row.partner_code) metadata.partner_code = row.partner_code;
  // A subscription with a code charges its lines at list (MESITA-6577).
  const placeCents = codedSubscription ? args.discount!.list.placeCents : row.place_amount_cents ?? row.amount_cents;
  const planListCents = codedSubscription ? args.discount!.list.planCents : row.plan_amount_cents;
  const lineItems: Record<string, unknown>[] = [
    standard && standard.unitAmountCents === placeCents
      ? { quantity: 1, price: standard.priceId }
      : standard
      ? { quantity: 1, price_data: { currency: PLACE_CREATE_CURRENCY, unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY), product: standard.productId } }
      : {
        quantity: 1,
        price_data: {
          currency: PLACE_CREATE_CURRENCY,
          unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY),
          product_data: { name: checkoutLineName(row.name), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
        },
      },
  ];
  if (isSubscriptionRow(row) && (plan === 1 || plan === 2)) {
    // MESITA-6466: one Checkout in mode subscription, the one-time Standard
    // line beside the yearly plan line, both charged now (no trial_end).
    metadata.plan_tier = String(plan);
    metadata.plan_mode = "subscription";
    const subscriptionMeta: Record<string, string> = {
      // C5: the subscription names the payment row as its place until the
      // place exists; the plan's start points it at the place.
      ...planCheckoutMetadata({ kind: PREMIER_SUBSCRIPTION_KIND, placeId: row.id, payerId: row.consumer_id ?? "", flowId: row.funnel_flow_id ?? null }),
      tier: String(plan),
      place_create_row_id: row.id,
    };
    lineItems.push({
      quantity: 1,
      ...(args.planLine ?? {
        price_data: {
          currency: PLACE_CREATE_CURRENCY,
          unit_amount: toStripeAmount(planListCents, PLACE_CREATE_CURRENCY),
          recurring: { interval: "year", interval_count: 1 },
          product_data: { name: `${checkoutPlanLineName(plan)}, renews yearly` },
        },
      }),
    });
    return {
      mode: "subscription",
      payment_method_types: ["card"],
      ...customer,
      client_reference_id: row.id,
      success_url: urls.success,
      cancel_url: urls.cancel,
      expires_at: sessionExpiresSec(row),
      metadata,
      line_items: lineItems,
      // MESITA-6577: the code's discount, on the first invoice only.
      ...(codedSubscription ? { discounts: [{ coupon: args.discount!.coupon }] } : {}),
      subscription_data: {
        metadata: subscriptionMeta,
        description: `${refillLabel(plan)} · ${refillPerk(plan)} · ${(row.name ?? "").trim() || "a new place"}`.slice(0, 500),
      },
    };
  }
  if (plan > 0) {
    // One line per part, one payment (MESITA-5712).
    metadata.plan_tier = String(plan);
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: PLACE_CREATE_CURRENCY,
        unit_amount: toStripeAmount(row.plan_amount_cents, PLACE_CREATE_CURRENCY),
        product_data: { name: checkoutPlanLineName(plan as 1 | 2), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
      },
    });
  }
  return {
    mode: "payment",
    payment_method_types: ["card"],
    ...customer,
    client_reference_id: row.id,
    success_url: urls.success,
    cancel_url: urls.cancel,
    expires_at: sessionExpiresSec(row),
    metadata,
    line_items: lineItems,
    payment_intent_data: { metadata },
  };
}

type SessionRead =
  | {
    kind: "paid";
    paymentIntent: string | null;
    charge: string | null;
    /** MESITA-6466: a subscription-mode session's subscription, and the invoice that paid it. */
    subscription?: string | null;
    invoice?: string | null;
  }
  /** Stripe still takes payment (`open`) or completed without payment (M1). */
  | { kind: "pending"; open: boolean; url: string | null }
  | { kind: "expired" }
  | { kind: "mismatch"; why: string; /** The session completed or paid: money may be involved, so the row stays open (M1). */ settled?: boolean };

/** What a session says about THIS row. Security: nothing is trusted unless
 *  the session is the row's own (id, metadata.row_id, guest) and charges the
 *  row's amount, currency and mode. Paid only on `payment_status = paid`. */
export function classifyPlaceCreateSession(session: Record<string, unknown>, row: PlaceCreateRow): SessionRead {
  const meta = (session.metadata ?? {}) as Record<string, string>;
  if (row.checkout_session_id && session.id !== row.checkout_session_id) return { kind: "mismatch", why: "session_id" };
  if (meta.row_id !== row.id) return { kind: "mismatch", why: "row_id" };
  // An anonymous row (MESITA-6612) matches only a session that names no guest.
  if ((meta.consumer_id ?? null) !== row.consumer_id) return { kind: "mismatch", why: "consumer" };
  // The total is the row's stored total, and the row's parts add up to it.
  if (session.amount_total !== toStripeAmount(row.amount_cents, row.currency)) return { kind: "mismatch", why: "amount" };
  if (row.place_amount_cents != null && row.place_amount_cents + (row.plan_amount_cents ?? 0) !== row.amount_cents) {
    return { kind: "mismatch", why: "parts" };
  }
  if ((meta.plan_tier ?? "0") !== String(row.plan_tier ?? 0)) return { kind: "mismatch", why: "plan" };
  // A discounted row: its total is the list less the discount, and the
  // session names the same code (MESITA-5752). A session for the list price
  // already failed the amount above.
  if (row.partner_code) {
    if (row.list_amount_cents == null || row.list_amount_cents - (row.discount_cents ?? 0) !== row.amount_cents) {
      return { kind: "mismatch", why: "discount" };
    }
  }
  if ((meta.partner_code ?? "") !== (row.partner_code ?? "")) return { kind: "mismatch", why: "partner_code" };
  if (String(session.currency ?? "").toLowerCase() !== row.currency) return { kind: "mismatch", why: "currency" };
  if (session.livemode !== row.livemode) return { kind: "mismatch", why: "livemode" };
  // MESITA-6466: a subscription row is paid only by a subscription session,
  // and a one-time row never by one (a session that names no mode is the
  // one-time kind, as every session before).
  const subscription = isSubscriptionRow(row);
  if ((session.mode === "subscription") !== subscription) return { kind: "mismatch", why: "mode" };
  if (subscription && session.payment_status === "paid") {
    const sub = stripeObjectId(session.subscription);
    if (!sub) return { kind: "mismatch", why: "no_subscription" };
    return { kind: "paid", paymentIntent: null, charge: null, subscription: sub, invoice: stripeObjectId(session.invoice) };
  }
  if (session.payment_status === "paid") {
    const pi = session.payment_intent;
    let paymentIntent: string | null = null;
    let charge: string | null = null;
    if (typeof pi === "string") paymentIntent = pi;
    else if (pi && typeof pi === "object") {
      const o = pi as { id?: unknown; latest_charge?: unknown };
      paymentIntent = typeof o.id === "string" ? o.id : null;
      const lc = o.latest_charge;
      charge = typeof lc === "string" ? lc : lc && typeof lc === "object" ? String((lc as { id?: unknown }).id ?? "") || null : null;
    }
    return { kind: "paid", paymentIntent, charge };
  }
  if (session.status === "expired") return { kind: "expired" };
  return {
    kind: "pending",
    open: session.status === "open",
    url: typeof session.url === "string" ? session.url : null,
  };
}

export async function readPlaceCreateSession(stripe: StripeCall, row: PlaceCreateRow): Promise<SessionRead> {
  const id = row.checkout_session_id;
  if (!id) return { kind: "mismatch", why: "no_session" };
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(id)}`, { expand: ["payment_intent"] });
  const read = classifyPlaceCreateSession(session, row);
  if (read.kind === "paid" && read.subscription && read.invoice) {
    // The first invoice's PaymentIntent, so a refund of the add can be made
    // (the session of a subscription names none).
    return { ...read, paymentIntent: await paymentIntentOfInvoice(stripe, read.invoice) };
  }
  if (read.kind !== "mismatch") return read;
  return { ...read, settled: session.status === "complete" || session.payment_status === "paid" };
}

/** MESITA-6630: was this row opened by the anonymous door? consumer_id null
 *  alone does not say so (a deleted guest's row is SET NULL too); the row's
 *  own `anonymous` mark does, set only by place_create_open p_anonymous. A row
 *  opened before the mark existed is unmarked: false. No Stripe read. */
export function openedAnonymously(row: Pick<PlaceCreateRow, "consumer_id" | "anonymous">): boolean {
  return row.anonymous === true && row.consumer_id === null;
}

/** The PaymentIntent that paid an invoice (invoice_payments on this API
 *  version; the invoice's own field before it), or null. */
export async function paymentIntentOfInvoice(stripe: StripeCall, invoiceId: string): Promise<string | null> {
  const list = await stripe("GET", "invoice_payments", { invoice: invoiceId, limit: 10 });
  for (const p of (list.data ?? []) as Record<string, unknown>[]) {
    const pi = stripeObjectId(((p.payment ?? {}) as Record<string, unknown>).payment_intent);
    if (pi && (p.status === undefined || p.status === "paid")) return pi;
  }
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  return stripeObjectId(invoice.payment_intent);
}

/** Stripe's idempotency keys of a subscription row's steps (MESITA-6466). */
export const subscriptionPlaceKey = (rowId: string) => `place-create-sub-place-${rowId}`;
export const subscriptionCancelKey = (rowId: string) => `place-create-sub-cancel-${rowId}`;
