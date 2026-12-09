// The Premier subscription as its owner and its payer see and steer it
// (MESITA-6473, pricing plan step 11, C18). Behind `premier_subscriptions`
// (off): with the flag off every door here answers 404 not_available and the
// reads add nothing, so the one-time packs read exactly as before.
//
//   ownerView     Business › Premier (business-premier-get): the place's live
//                 subscription (active or past_due) with tier, renewal date,
//                 the yearly price, who pays ("you" or "guest", never a name),
//                 whether the caller may flip renewal and Upgrade to Max
//   payerViews    Me › Plan (consumer-premier-subscriptions-list): every
//                 subscription the guest pays, with the place, and "managed by
//                 the owner" once someone else holds the place's owner seat
//   setRenewal    the renewal toggle (business-premier-renewal-set,
//                 consumer-premier-renewal-set): Stripe's cancel_at_period_end
//                 first, then the row rewritten from Stripe's answer through
//                 applySubscription → premier_subscription_sync, the one
//                 writer, exactly as the webhook would
//   startPortal   Stripe's Customer Portal (business-premier-portal-start) for
//                 the caller's OWN Stripe customer, read from
//                 consumer_stripe_customers by the caller's id; the body never
//                 names a customer
//
// Who steers renewal (the owner-over-payer rule, which the Portal cannot
// hold, so the toggle is ours and the Portal's cancellation is off):
//   - nobody owns the place: the payer
//   - a live owner seat: the owner; the payer reads "Managed by the owner"
//   - the owner turns renewal OFF on any live subscription of the place, but
//     ON only when the owner pays it: Mesita never re-arms a guest's card on
//     someone else's word
//   - a revoked claim hands control back to the payer (read from the seats
//     each time, no row changes)
// Pro → Max stays at the start door (subscription-checkout.ts upgradeToMax);
// this module only says whether the owner is offered it.
//
// Docs › Discovery › Premier subscription views.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { isUuid } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, type StripeCall, StripeError, stripeClient } from "../integrations/stripe/stripe.ts";
import { keyNotConfigured, missingStripeKeyVar } from "../pricing/stripe-catalog.ts";
import { premierPackCents } from "../pricing/platform-prices.ts";
import { PREMIER_CURRENCY, readCustomer } from "./boost.ts";
import { refillSeats } from "./refill-checkout.ts";
import { SUBSCRIPTION_COLUMNS, type SubscriptionEventStore, subscriptionEventStore, type SubscriptionRow } from "./premier-subscriptions.ts";
import { applySubscription } from "./subscription-events.ts";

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
  /** Someone else holds the place's live owner seat: no toggle here. */
  managed_by_owner: boolean;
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
    can_toggle: !managed && status !== "scheduled",
  };
}

// ── The renewal toggle ─────────────────────────────────────────────────────

export type ManageDeps = {
  /** The premier_subscriptions flag. */
  enabled: () => Promise<boolean>;
  /** The one writer's event store: byId, and sync through applySubscription. */
  subs: SubscriptionEventStore;
  /** The place's row in status active or past_due, in this mode. */
  liveRowOf: (placeId: string, livemode: boolean) => Promise<SubscriptionRow | null>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  /** Mesita's own Stripe in STRIPE_MODE's universe, or null with no key. */
  stripe: StripeCall | null;
  livemode: boolean;
  nowMs: number;
  missingKeyVar?: () => string;
};

export function notAvailable(): Response {
  return json({ ok: false, code: "not_available", error: "Premier subscriptions aren't on yet." }, 404);
}

function bad(code: string, error: string): Response {
  return json({ ok: false, code, error }, 400);
}

function noSubscription(): Response {
  return json({ ok: false, code: "not_found", error: "There's no Premier subscription to change." }, 404);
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

/** Who asks, and through which door. `business`: body {place_id, renew};
 *  `consumer`: body {subscription_id, renew}, the row the guest pays. */
export type RenewalCaller = { userId: string; door: "business" | "consumer" };

/** The renewal toggle, both doors. Stripe first, then the row from Stripe's
 *  answer; an unchanged state answers at once with no Stripe call. */
export async function setRenewal(deps: ManageDeps, caller: RenewalCaller, body: Obj): Promise<Response> {
  if (!(await deps.enabled())) return notAvailable();
  if (typeof body.renew !== "boolean") return bad("renew_invalid", "renew must be true or false");
  const renew = body.renew;

  let row: SubscriptionRow | null;
  let seats: ManagerRow[];
  if (caller.door === "business") {
    if (!isUuid(body.place_id)) return bad("place_invalid", "place_id must be a Mesita place id");
    seats = await deps.seats(body.place_id);
    // Only the verified owner steers renewal from the Business side.
    if (!liveOwners(seats, deps.nowMs).some((s) => s.consumer_id === caller.userId)) {
      return json({ ok: false, code: "owner_only", error: "Only the place's owner can change its Premier renewal." }, 403);
    }
    row = await deps.liveRowOf(body.place_id, deps.livemode);
    if (!row) return noSubscription();
    if (renew && row.payer_id !== caller.userId) {
      return json({
        ok: false,
        code: "not_payer",
        error: "A guest pays this Premier, so only they can turn its renewal back on. You can subscribe yourself once it ends.",
      }, 403);
    }
  } else {
    if (!isUuid(body.subscription_id)) return bad("subscription_invalid", "subscription_id must be a Premier subscription id");
    row = await deps.subs.byId(body.subscription_id);
    // Another guest's row reads as no row: nothing about it leaves here.
    if (!row || row.payer_id !== caller.userId || row.livemode !== deps.livemode) return noSubscription();
    if (!(LIVE_STATUSES as readonly string[]).includes(row.status)) {
      return json({ ok: false, code: "not_renewable", error: "This Premier isn't running, so its renewal can't change." }, 409);
    }
    seats = await deps.seats(row.place_id);
    const owners = liveOwners(seats, deps.nowMs);
    if (owners.length > 0 && !owners.some((s) => s.consumer_id === caller.userId)) {
      return json({ ok: false, code: "place_managed_by_owner", error: "This place is managed by its owner now, so they decide its renewal." }, 403);
    }
  }

  if (row.cancel_at_period_end === !renew) {
    return json({ ok: true, renews: renew, period_end: row.current_period_end, changed: false });
  }
  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);
  if (!row.stripe_subscription_id) {
    return json({ ok: false, code: "not_renewable", error: "This Premier isn't running, so its renewal can't change." }, 409);
  }

  let sub: Obj;
  try {
    sub = await deps.stripe("POST", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, { cancel_at_period_end: !renew });
  } catch (err) {
    console.error("[premier-renewal] stripe_failed", JSON.stringify({ row_id: row.id, renew, error: String(err) }));
    return stripeFailed(err);
  }
  // The row follows Stripe through the one writer, as the webhook would; a
  // failed write is logged and the webhook or the cron's resync lands it.
  try {
    await applySubscription({ subs: deps.subs, stripe: deps.stripe, livemode: deps.livemode, nowMs: deps.nowMs }, `premier-renewal-${row.id}`, sub, { row });
  } catch (err) {
    console.error("[premier-renewal] sync_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
  }
  const renews = sub.cancel_at_period_end !== true;
  console.log("[premier-renewal] set", JSON.stringify({ row_id: row.id, door: caller.door, renews }));
  return json({ ok: true, renews, period_end: row.current_period_end, changed: true });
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

/** The renewal doors' deps on the database and STRIPE_MODE's key. */
export function manageDeps(admin: SupabaseClient): ManageDeps {
  const key = boostStripeKey();
  return {
    enabled: () => flagOn(admin, "premier_subscriptions"),
    subs: subscriptionEventStore(admin),
    liveRowOf: (placeId, livemode) => readLiveRow(admin, placeId, livemode),
    seats: (placeId) => refillSeats(admin, placeId),
    stripe: key ? stripeClient(key) : null,
    livemode: boostLivemode(),
    nowMs: Date.now(),
  };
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
