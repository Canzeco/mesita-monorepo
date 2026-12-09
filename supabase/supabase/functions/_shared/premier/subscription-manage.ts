// The Premier subscription as its owner and its payer see and steer it
// (MESITA-6473, pricing plan step 11, C18). Behind `premier_subscriptions`
// (off): with the flag off the Portal door answers 404 not_available and the
// reads add nothing, so the one-time packs read exactly as before.
//
//   ownerView     Business › Premier (business-premier-get): the place's live
//                 subscription (active or past_due) with tier, renewal date,
//                 the yearly price, who pays ("you" or "guest", never a name),
//                 whether the caller may flip renewal and Upgrade to Max
//   payerViews    Me › Plan (consumer-premier-subscriptions-list): every
//                 subscription the guest pays, with the place, and "managed by
//                 the owner" once someone else holds the place's owner seat
//   startPortal   Stripe's Customer Portal (business-premier-portal-start) for
//                 the caller's OWN Stripe customer, read from
//                 consumer_stripe_customers by the caller's id; the body never
//                 names a customer
//
// The renewal toggle itself is MESITA-6468's: consumer-premier-renewal and
// business-premier-renewal (renewal-control.ts handleRenewal, actions
// renewal_on · renewal_off · take_over). The views here only say who may
// press it, by the same rule (the Portal cannot hold it, so its cancellation
// is off):
//   - nobody owns the place: the payer
//   - a live owner seat: the owner; the payer reads "Managed by the owner"
//   - the payer may ALWAYS turn renewal OFF on a row they pay (MESITA-6482):
//     after a claim too, and on their scheduled take-over, which it cancels
//     before the first charge. Back ON keeps the owner rules above
//   - the owner turns renewal OFF on any live subscription of the place, but
//     ON only when the owner pays it (403 not_payer): Mesita never re-arms a
//     guest's card on someone else's word
//   - a revoked claim hands control back to the payer (read from the seats
//     each time, no row changes)
// Pro → Max stays at the start door (subscription-checkout.ts upgradeToMax);
// this module only says whether the owner is offered it.
//
// Docs › Discovery › Premier subscription views.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { readPlaces } from "../places/place-read.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, type StripeCall, StripeError, stripeClient } from "../integrations/stripe/stripe.ts";
import { keyNotConfigured, missingStripeKeyVar } from "../pricing/stripe-catalog.ts";
import { premierPackCents } from "../pricing/platform-prices.ts";
import { PREMIER_CURRENCY, readCustomer } from "./boost.ts";
import { refillSeats } from "./refill-checkout.ts";
import { SUBSCRIPTION_COLUMNS, type SubscriptionRow } from "./premier-subscriptions.ts";

type Obj = Record<string, unknown>;
type Tier = 1 | 2;

/** The statuses a view shows and renewal can be set on. */
export const LIVE_STATUSES = ["active", "past_due"] as const;
/** What Me › Plan lists: live rows and the owner's scheduled take-over. */
export const PAYER_STATUSES = ["active", "past_due", "scheduled"] as const;

/** Business › Premier's card. */
export type OwnerView = {
  id: string;
  tier: Tier;
  status: "active" | "past_due";
  /** Renewal on (Stripe's cancel_at_period_end false). */
  renews: boolean;
  /** The paid period's end: the renewal date, or the last day when renewal is off. */
  period_end: string | null;
  price_cents: number;
  currency: string;
  payer: "you" | "guest";
  /** The caller may turn renewal off (and on, see `can_turn_on`). */
  can_toggle: boolean;
  /** The caller may turn renewal back on: the owner who pays. */
  can_turn_on: boolean;
  /** Upgrade to Max: offered to the owner who pays a Pro; `past_due` shows
   *  it held until the card is fixed; null not offered. */
  upgrade: "available" | "past_due" | null;
};

/** One row of Me › Plan. */
export type PayerView = {
  id: string;
  place_id: string;
  place_name: string | null;
  tier: Tier;
  status: "active" | "past_due" | "scheduled";
  renews: boolean;
  period_end: string | null;
  /** Someone else holds the place's live owner seat: renewal can still be
   *  turned off here, never back on. */
  managed_by_owner: boolean;
  /** The toggle works in the direction it points: off while the row renews
   *  (always the payer's, MESITA-6482), on only when nobody else owns the
   *  place and the row is not a scheduled take-over. */
  can_toggle: boolean;
};

function liveOwners(seats: readonly ManagerRow[], nowMs: number): ManagerRow[] {
  return seats.filter((s) => s.role === "owner" && isLiveManager(s, nowMs));
}

/** Business › Premier's view of the place's live row. Pure. */
export function ownerView(
  row: SubscriptionRow,
  viewerId: string | null,
  seats: readonly ManagerRow[],
  prices: Record<Tier, number>,
  nowMs: number,
): OwnerView {
  const isOwner = viewerId !== null && liveOwners(seats, nowMs).some((s) => s.consumer_id === viewerId);
  const pays = viewerId !== null && row.payer_id === viewerId;
  const status = row.status === "past_due" ? "past_due" : "active";
  return {
    id: row.id,
    tier: row.tier,
    status,
    renews: !row.cancel_at_period_end,
    period_end: row.current_period_end,
    price_cents: prices[row.tier],
    currency: PREMIER_CURRENCY,
    payer: pays ? "you" : "guest",
    can_toggle: isOwner,
    can_turn_on: isOwner && pays,
    upgrade: isOwner && pays && row.tier === 1 ? (status === "past_due" ? "past_due" : "available") : null,
  };
}

/** Me › Plan's view of one row the guest pays. Pure. */
export function payerView(
  row: SubscriptionRow,
  payerId: string,
  placeName: string | null,
  seats: readonly ManagerRow[],
  nowMs: number,
): PayerView {
  const owners = liveOwners(seats, nowMs);
  const managed = owners.length > 0 && !owners.some((s) => s.consumer_id === payerId);
  const status = row.status === "past_due" ? "past_due" : row.status === "scheduled" ? "scheduled" : "active";
  return {
    id: row.id,
    place_id: row.place_id,
    place_name: placeName,
    tier: row.tier,
    status,
    renews: !row.cancel_at_period_end,
    period_end: row.current_period_end,
    managed_by_owner: managed,
    // The cardholder can always stop future charges (MESITA-6482); turning
    // back on keeps the owner rules, and a cancelled take-over is gone.
    can_toggle: !row.cancel_at_period_end || (!managed && status !== "scheduled"),
  };
}

export function notAvailable(): Response {
  return json({ ok: false, code: "not_available", error: "Premier subscriptions aren't on yet." }, 404);
}

function bad(code: string, error: string): Response {
  return json({ ok: false, code, error }, 400);
}

function stripeFailed(err: unknown): Response {
  const refused = err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 409 && err.httpStatus !== 429;
  return json({
    ok: false,
    code: "stripe_unavailable",
    retryable: !refused,
    error: "Stripe didn't take the change. Try again.",
  }, 502);
}

// ── The Customer Portal ────────────────────────────────────────────────────

export type PortalDeps = {
  enabled: () => Promise<boolean>;
  stripe: StripeCall | null;
  livemode: boolean;
  /** The caller's own Stripe customer in this mode (consumer_stripe_customers). */
  customerOf: (userId: string, livemode: boolean) => Promise<string | null>;
  missingKeyVar?: () => string;
};

/** A Customer Portal session for the caller's own customer: card changes and
 *  invoices. The customer is read by the caller's id only; a `customer` in
 *  the body is never read. Cancellation and plan changes are off in the
 *  Portal's configuration (the Stripe dashboard), so renewal stays ours. */
export async function startPortal(deps: PortalDeps, userId: string, body: Obj): Promise<Response> {
  if (!(await deps.enabled())) return notAvailable();
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return bad("return_url_invalid", "return_url must be a Mesita address");
  }
  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
  const customer = await deps.customerOf(userId, deps.livemode);
  if (!customer) {
    return json({ ok: false, code: "no_customer", error: "You have no card or invoices with Mesita yet." }, 404);
  }
  try {
    const session = await deps.stripe("POST", "billing_portal/sessions", { customer, return_url: returnUrl });
    if (typeof session.url !== "string") throw new Error("portal session has no url");
    return json({ ok: true, url: session.url });
  } catch (err) {
    console.error("[premier-portal] stripe_failed", JSON.stringify({ user_id: userId, error: String(err) }));
    return stripeFailed(err);
  }
}

// ── On the database ────────────────────────────────────────────────────────

/** The place's live row (active or past_due) in this mode; the one-active
 *  index allows one. Throws when the read fails. */
export async function readLiveRow(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<SubscriptionRow | null> {
  const { data, error } = await admin
    .from("premier_subscriptions")
    .select(SUBSCRIPTION_COLUMNS)
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .in("status", [...LIVE_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
  return (data as SubscriptionRow | null) ?? null;
}

/** The Portal door's deps on the database and STRIPE_MODE's key. */
export function portalDeps(admin: SupabaseClient): PortalDeps {
  const key = boostStripeKey();
  return {
    enabled: () => flagOn(admin, "premier_subscriptions"),
    stripe: key ? stripeClient(key) : null,
    livemode: boostLivemode(),
    customerOf: (userId, livemode) => readCustomer(admin, userId, livemode),
  };
}

/** business-premier-get's `subscription` (flag on): the place's live row as
 *  its owner sees it, or null. */
export async function readOwnerSubscription(
  admin: SupabaseClient,
  placeId: string,
  viewerId: string | null,
  seats: readonly ManagerRow[],
): Promise<OwnerView | null> {
  const row = await readLiveRow(admin, placeId, boostLivemode());
  if (!row) return null;
  return ownerView(row, viewerId, seats, await premierPackCents(admin), Date.now());
}

/** Me › Plan's list: the subscriptions this guest pays, newest first. */
export async function listPayerSubscriptions(admin: SupabaseClient, payerId: string): Promise<PayerView[]> {
  const { data, error } = await admin
    .from("premier_subscriptions")
    .select(SUBSCRIPTION_COLUMNS)
    .eq("payer_id", payerId)
    .eq("livemode", boostLivemode())
    .in("status", [...PAYER_STATUSES])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
  const rows = (data ?? []) as SubscriptionRow[];
  if (rows.length === 0) return [];
  const placeIds = [...new Set(rows.map((r) => r.place_id))];
  const [names, seatsByPlace] = await Promise.all([
    readPlaces(admin, "id, name").in("id", placeIds).then(({ data: places, error: placesErr }) => {
      if (placesErr) throw new Error(`places read: ${placesErr.message}`);
      return new Map(((places ?? []) as Array<{ id: string; name: string | null }>).map((p) => [p.id, p.name]));
    }),
    Promise.all(placeIds.map(async (id) => [id, await refillSeats(admin, id)] as const)).then((pairs) => new Map(pairs)),
  ]);
  const nowMs = Date.now();
  return rows.map((r) => payerView(r, payerId, names.get(r.place_id) ?? null, seatsByPlace.get(r.place_id) ?? [], nowMs));
}
