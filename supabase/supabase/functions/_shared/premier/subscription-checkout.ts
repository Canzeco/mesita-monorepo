// Premier as a yearly Stripe subscription: the start (MESITA-6462, pricing
// plan step 2, part 2 of 5). Both Premier doors reach it through startRefill
// (refill-checkout.ts) while the `premier_subscriptions` flag is on:
// consumer-premier-refill-start (the guest app's Upgrade page) and
// business-premier-start (the Business app). Off, they sell the one-time
// 365-day packs exactly as before; the flag stays off until the webhook
// handlers (MESITA-6463) turn a paid Checkout into an `active` row.
//
// One start, in this order, nothing written before the checks pass:
//   1. the body: a price key other than `default` → 400 price_key_not_default;
//      a partner code → partner_codes_off (codes do not apply to Premier)
//   2. the place (premier_refill_check's not_found · archived · unlisted)
//   3. who may buy (MESITA-6467, claim-gated upgrades): only the place's
//      verified owner. Nobody owns it → 403 claim_required (the app starts
//      the claim, consumer-premier-upgrade-start); an editor → 403
//      owner_only; anyone else → 403 place_managed_by_owner. Paying never
//      grants control: only a verified claim does
//   4. Stripe's key (503 not_configured, naming the env var)
//   5. a one-time Premier year still running → 409 premier_pack_active
//   6. the place's active row (premier_active's statuses):
//        active / past_due  409 premier_already_active; Max asked over Pro
//                           by the owner who also pays it → Stripe proration
//                           (always_invoice, pending_if_incomplete), refused
//                           409 upgrade_blocked_past_due while past_due and
//                           409 take_over_scheduled while an owner's
//                           take-over is open or scheduled (MESITA-6481);
//                           the renewal as it was is written to the
//                           subscription's metadata first
//                           (renewal_before_upgrade), so the webhook never
//                           turns on a renewal the payer had turned off
//        a take-over        an owner's take-over row (scheduled or
//                           pending_scheduled) → 409 take_over_scheduled,
//                           before any reservation (MESITA-6601): a second
//                           subscription would bill the take-over's year
//        a reservation      the same payer's open Checkout for the same tier
//                           is answered again (resumed); one that expired or
//                           never opened is released; another payer's live
//                           one is 409 premier_already_active with retry_after
//   7. the prices (Admin › Pricing, strict) and the stored Stripe Price
//      (platform_stripe_prices); a missing Price never stops the sale: the
//      line falls back to price_data, recurring yearly, and logs
//      catalog_price_missing (as the add checkout does since MESITA-6460)
//      The body's flow_id (the upgrade flow) is kept on the reservation only
//      when upgrade_flow_check says it is the caller's, on this place; an
//      open Checkout then writes checkout_started on it, and the row's move
//      to active writes upgrade_paid (a trigger, MESITA-6467)
//   8. the reservation row (pending_checkout), THEN Stripe, Idempotency-Key =
//      the reservation id. A Stripe 4xx releases the row (502
//      checkout_create_failed, retryable false). A timeout, a 5xx or a 409
//      marks it `unknown` (still active), looks for the session by
//      metadata.flow_id among the payer's sessions, and retries with the same
//      key at most twice; still nothing → 502 checkout_create_failed,
//      retryable true, the row stays `unknown` for the next start to settle.
//
// The Checkout lives 31 minutes (Stripe's 30-minute minimum, plus room for
// the retries, which must send the very same expires_at).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isLiveManager, type ManagerRow, ownerOnly } from "../business/place-access.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { premierPackForCharge, PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import {
  type CatalogRead,
  ensureCatalogProduct,
  keyNotConfigured,
  missingStripeKeyVar,
  planCheckoutMetadata,
  readCatalogPrice,
} from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { checkRefill, type RefillCheck, refillLabel, refillPerk, type RefillStart, type RefillTier, REFILL_REFUSED } from "./premier-purchase.ts";
import { renewalStore, type SubscriptionRow, type SubscriptionStore, subscriptionStore } from "./premier-subscriptions.ts";
import { claimRequired, parseUpgradeFlow, placeManagedByOwner, type UpgradeFunnel, upgradeFunnel } from "./upgrade-funnel.ts";

export const PREMIER_SUBSCRIPTION_KIND = "premier_subscription";

/** Subscription metadata upgradeToMax writes before Pro → Max: "on" or
 *  "off", the renewal as it was. The webhook turns renewal back on after the
 *  upgrade only when it was "on" (MESITA-6481). */
export const RENEWAL_BEFORE_UPGRADE = "renewal_before_upgrade";

/** The price key a tier charges (platform_prices, platform_stripe_prices). */
export const TIER_PRICE_KEY = { 1: "premier_pro_cents", 2: "premier_max_cents" } as const;

/** A reservation with no session this long is a start that died (or timed
 *  out) before Stripe answered: the next start reconciles it with Stripe. */
export const RECONCILE_AFTER_MS = 2 * 60 * 1000;

/** At most two retries after the first Stripe call (plan step 2). */
export const MAX_CREATE_RETRIES = 2;

/** One Stripe create may take this long before it counts as a timeout. */
export const CREATE_TIMEOUT_MS = 10_000;

/** What the start needs; `subscriptionDoorDeps` wires the real ones. */
export type SubscriptionDoorDeps = {
  store: SubscriptionStore;
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => number;
  place: (placeId: string, tier: RefillTier) => Promise<RefillCheck>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  prices: () => Promise<Record<RefillTier, number>>;
  catalog: (tier: RefillTier, cents: number) => Promise<CatalogRead>;
  customer: (userId: string, email: string | null) => Promise<string>;
  /** The Product a yearly Price is made on when none is stored (upgrade only). */
  product: (tier: RefillTier) => Promise<string>;
  createTimeoutMs?: number;
  missingKeyVar?: () => string;
  /** The upgrade funnel (MESITA-6467); absent, nothing is tracked. */
  funnel?: UpgradeFunnel;
  /** The place's owner's take-over row (scheduled, else pending_scheduled),
   *  or null (MESITA-6481). Throws. */
  takeOver: (placeId: string) => Promise<SubscriptionRow | null>;
};

export function subscriptionDoorDeps(
  admin: SupabaseClient,
  money: { stripe: StripeCall | null; livemode: boolean },
  seats: (placeId: string) => Promise<ManagerRow[]>,
): SubscriptionDoorDeps {
  return {
    store: subscriptionStore(admin),
    stripe: money.stripe,
    livemode: money.livemode,
    now: () => Date.now(),
    place: (placeId, tier) => checkRefill(admin, placeId, tier, { upgradeOk: true }),
    seats,
    prices: () => premierPackForCharge(admin),
    catalog: (tier, cents) => readCatalogPrice(admin, TIER_PRICE_KEY[tier], cents, money.livemode),
    customer: (userId, email) => ensureCustomer(admin, money.stripe!, userId, email, money.livemode),
    product: (tier) => ensureCatalogProduct(money.stripe!, TIER_PRICE_KEY[tier]),
    funnel: upgradeFunnel(admin),
    takeOver: async (placeId) => {
      const rows = await renewalStore(admin).placeRows(placeId);
      return rows.find((r) => r.status === "scheduled") ?? rows.find((r) => r.status === "pending_scheduled") ?? null;
    },
  };
}

// ── Answers ────────────────────────────────────────────────────────────────

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

/** "Dec 3, 2027", in UTC. */
export function longDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "14:05 UTC". */
export function clockUtc(iso: string): string {
  return `${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
}

export function alreadyActive(retryAfter: string | null = null): Response {
  return json({
    ok: false,
    code: "premier_already_active",
    error: retryAfter
      ? `Someone is completing payment for Premier at this place; try again after ${clockUtc(retryAfter)}.`
      : "This place already has Premier.",
    ...(retryAfter ? { retry_after: retryAfter } : {}),
  }, 409);
}

export function packActive(endsAt: string): Response {
  return json({
    ok: false,
    code: "premier_pack_active",
    error: `Your current Premier year runs until ${longDay(endsAt)}; you can subscribe from then.`,
    ends_at: endsAt,
  }, 409);
}

/** The owner's take-over is open or scheduled (MESITA-6481): Pro → Max
 *  would bill a year the take-over bills too; so would a new subscription
 *  (MESITA-6601). `own`: the caller is the take-over's payer. */
export function takeOverScheduled(startsAt: string | null, own = false): Response {
  return json({
    ok: false,
    code: "take_over_scheduled",
    error: startsAt
      ? `The owner's Premier starts on ${longDay(startsAt)}.`
      : own
      ? "Your Premier for this place is already scheduled; it starts on its own."
      : "The owner is taking over this Premier.",
    ...(startsAt ? { starts_at: startsAt } : {}),
  }, 409);
}

function createFailed(flowId: string, retryable: boolean): Response {
  return json({
    ok: false,
    code: "checkout_create_failed",
    error: retryable ? "Couldn't open checkout. Try again in a minute." : "Stripe refused this checkout.",
    retryable,
    flow_id: flowId,
  }, 502);
}

// ── Stripe's shapes ────────────────────────────────────────────────────────

/** The Checkout for one reservation: a yearly subscription, card only. Pure. */
export function subscriptionCheckoutParams(args: {
  customer: string;
  row: Pick<SubscriptionRow, "id" | "place_id" | "flow_id" | "tier">;
  payerId: string;
  placeName: string;
  returnUrl: string;
  expiresAtSec: number;
  /** The stored Price, or the yearly price_data the line falls back to. */
  line: Record<string, unknown>;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const metadata = {
    ...planCheckoutMetadata({ kind: PREMIER_SUBSCRIPTION_KIND, placeId: args.row.place_id, payerId: args.payerId, flowId: args.row.flow_id }),
    reservation_id: args.row.id,
    tier: String(args.row.tier),
  };
  return {
    mode: "subscription",
    payment_method_types: ["card"],
    customer: args.customer,
    client_reference_id: args.row.id,
    // The apps' return path already reads ?refill=<session> (MESITA-5448).
    success_url: `${args.returnUrl}${sep}refill={CHECKOUT_SESSION_ID}`,
    cancel_url: args.returnUrl,
    expires_at: args.expiresAtSec,
    metadata,
    subscription_data: {
      metadata,
      description: `${refillLabel(args.row.tier)} · ${refillPerk(args.row.tier)} · ${args.placeName}`.slice(0, 500),
    },
    line_items: [{ quantity: 1, ...args.line }],
  };
}

/** The line: the stored yearly Price, or price_data on the stored Product
 *  (a Price for another amount) or an inline one. Pure. */
export function subscriptionLine(read: CatalogRead | null, tier: RefillTier, cents: number): Record<string, unknown> {
  if (read?.ok) return { price: read.price.priceId };
  const product = read && !read.ok && read.stale ? { product: read.stale.productId } : {
    product_data: { name: `${refillLabel(tier)} · ${refillPerk(tier)} · yearly` },
  };
  return { price_data: { currency: PREMIER_CURRENCY, unit_amount: cents, recurring: { interval: "year", interval_count: 1 }, ...product } };
}

/** A Stripe error that is Stripe's verdict on the request (nothing was made):
 *  a 4xx other than 409 (an idempotent twin still in flight). */
function isRefusal(err: unknown): err is StripeError {
  return err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 409;
}

// ── A reservation already there ────────────────────────────────────────────

type Resolved =
  | { kind: "open"; url: string; sessionId: string }
  | { kind: "complete" }
  | { kind: "gone" }
  | { kind: "pending" };

/** The session a reservation opened, found among its payer's sessions by
 *  metadata.flow_id (a create that timed out leaves no id on the row). */
async function findSessionByFlow(deps: SubscriptionDoorDeps, row: SubscriptionRow, customer: string | null): Promise<Record<string, unknown> | null> {
  if (!customer || !row.flow_id) return null;
  const list = await deps.stripe!("GET", "checkout/sessions", { customer, limit: 20 });
  const all = (list.data ?? []) as Record<string, unknown>[];
  return all.find((s) => (s.metadata as Record<string, unknown> | undefined)?.flow_id === row.flow_id) ?? null;
}

/** What Stripe says of a reservation now. Writes only the session it found
 *  (setSession); the caller releases a gone one. */
async function resolveReservation(deps: SubscriptionDoorDeps, row: SubscriptionRow): Promise<Resolved> {
  const nowMs = deps.now();
  let session: Record<string, unknown> | null = null;
  if (row.stripe_checkout_session_id) {
    session = await deps.stripe!("GET", `checkout/sessions/${encodeURIComponent(row.stripe_checkout_session_id)}`);
  } else {
    if (nowMs - Date.parse(row.created_at) < RECONCILE_AFTER_MS) return { kind: "pending" };
    session = await findSessionByFlow(deps, row, row.payer_id ? await deps.store.customerOf(row.payer_id, row.livemode) : null);
    if (!session) return { kind: "gone" };
    const expires = typeof session.expires_at === "number" ? new Date(session.expires_at * 1000).toISOString() : null;
    await deps.store.setSession(row.id, String(session.id), expires);
  }
  if (session.status === "complete") return { kind: "complete" };
  if (session.status !== "open") return { kind: "gone" };
  // Stripe closes an expired session lazily; past its time it is closed here.
  const expiresMs = typeof session.expires_at === "number" ? session.expires_at * 1000 : Infinity;
  if (expiresMs <= nowMs) {
    try {
      await deps.stripe!("POST", `checkout/sessions/${encodeURIComponent(String(session.id))}/expire`);
      return { kind: "gone" };
    } catch {
      return { kind: "complete" }; // paid in the last second: Stripe's word stands
    }
  }
  return typeof session.url === "string" ? { kind: "open", url: session.url, sessionId: String(session.id) } : { kind: "pending" };
}

/** `clear` when the reservation ended (released here) or a Response. */
async function answerReservation(deps: SubscriptionDoorDeps, row: SubscriptionRow, userId: string, tier: RefillTier): Promise<"clear" | Response> {
  const mine = row.payer_id === userId;
  const nowMs = deps.now();
  const expiresMs = row.expires_at ? Date.parse(row.expires_at) : NaN;
  const settled = row.stripe_checkout_session_id !== null && row.status === "pending_checkout";
  // Another payer's live Checkout: refused before any Stripe call.
  if (!mine && settled && Number.isFinite(expiresMs) && expiresMs > nowMs) return alreadyActive(row.expires_at);
  if (!mine && !settled && nowMs - Date.parse(row.created_at) < RECONCILE_AFTER_MS) return alreadyActive(row.expires_at);

  const r = await resolveReservation(deps, row);
  if (r.kind === "gone") {
    await deps.store.release(row.id);
    return "clear";
  }
  if (r.kind === "open" && mine && row.tier === tier) {
    return json({ ok: true, url: r.url, mode: "subscription", flow_id: row.flow_id, expires_at: row.expires_at, resumed: true });
  }
  if (r.kind === "open" && mine) {
    // The same payer's Checkout for the other tier: closed, then this start.
    try {
      await deps.stripe!("POST", `checkout/sessions/${encodeURIComponent(r.sessionId)}/expire`);
    } catch {
      return alreadyActive(row.expires_at);
    }
    await deps.store.release(row.id);
    return "clear";
  }
  return alreadyActive(r.kind === "complete" ? null : row.expires_at);
}

// ── Pro → Max on a running subscription ────────────────────────────────────

async function upgradeToMax(
  deps: SubscriptionDoorDeps,
  row: SubscriptionRow,
  userId: string,
  seats: ManagerRow[],
): Promise<Response> {
  const nowMs = deps.now();
  const ownsPlace = seats.some((s) => s.role === "owner" && isLiveManager(s, nowMs) && s.consumer_id === userId);
  // Only the payer's card can be charged: offered to an owner who also pays.
  if (!ownsPlace || row.payer_id !== userId) {
    return json({ ok: false, code: "owner_only", error: "Only the owner who pays this Premier can move it to Mesita Max." }, 403);
  }
  if (row.status === "past_due") {
    return json({ ok: false, code: "upgrade_blocked_past_due", error: "The last Premier payment failed; update the card before moving to Mesita Max." }, 409);
  }
  if (row.status !== "active" || !row.stripe_subscription_id) return alreadyActive();
  // An owner's take-over open or scheduled: refused before any Stripe call.
  const takeOver = await deps.takeOver(row.place_id);
  if (takeOver) return takeOverScheduled(takeOver.status === "scheduled" ? row.current_period_end : null);

  let pack: Record<RefillTier, number>;
  try {
    pack = await deps.prices();
  } catch {
    return json(PRICES_UNREADABLE, 503);
  }
  const stripe = deps.stripe!;
  const subPath = `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`;
  try {
    const sub = await stripe("GET", subPath);
    const item = (((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Record<string, unknown>[])[0];
    if (!item?.id) throw new Error("subscription has no item");
    let read: CatalogRead | null = null;
    try {
      read = await deps.catalog(2, pack[2]);
    } catch (err) {
      console.warn("[premier-subscription] catalog_price_missing", JSON.stringify({ price_key: TIER_PRICE_KEY[2], why: "read_failed", error: String(err) }));
    }
    const price = read?.ok ? { price: read.price.priceId } : {
      price_data: {
        currency: PREMIER_CURRENCY,
        unit_amount: pack[2],
        recurring: { interval: "year", interval_count: 1 },
        product: read && !read.ok && read.stale ? read.stale.productId : await deps.product(2),
      },
    };
    if (!read?.ok) console.warn("[premier-subscription] catalog_price_missing", JSON.stringify({ price_key: TIER_PRICE_KEY[2], why: "upgrade" }));
    // The renewal as it is now, for the webhook: it turns renewal back on
    // after the upgrade only when it was on here. Read again right before
    // the write (MESITA-6488): a renewal_off that landed during the catalog
    // calls above is never overwritten with the first read's "on". A pending
    // update takes no metadata, so it is its own update first. No
    // Idempotency-Key: setting a value is safe to repeat, and a key per value
    // would replay a stale write within Stripe's 24 hours (off, on, off
    // again would leave "on").
    const fresh = await stripe("GET", subPath);
    const renewalBefore = fresh.cancel_at_period_end === true ? "off" : "on";
    await stripe("POST", subPath, { metadata: { [RENEWAL_BEFORE_UPGRADE]: renewalBefore } });
    // The key names the line it sends (the stored Price, else the Product of
    // its price_data): a retry once a Price is stored is a new request.
    const lineId = "price" in price ? price.price : price.price_data.product;
    const updated = await stripe("POST", subPath, {
      items: [{ id: item.id, ...price }],
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
      expand: ["latest_invoice"],
    }, { idempotencyKey: `premier-upgrade-${row.id}-${pack[2]}-${lineId}` });
    const pending = updated.pending_update !== null && updated.pending_update !== undefined;
    const invoice = updated.latest_invoice as Record<string, unknown> | null | undefined;
    const url = pending && typeof invoice?.hosted_invoice_url === "string" ? invoice.hosted_invoice_url : undefined;
    // The row's tier is the webhook's to write (C8), once Stripe confirms.
    return json({ ok: true, upgraded: !pending, pending, ...(url ? { url } : {}) });
  } catch (err) {
    console.error("[premier-subscription] upgrade_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
    return createFailed(row.flow_id ?? row.id, !isRefusal(err));
  }
}

// ── Who may change the tier ────────────────────────────────────────────────

/** Pure. null when the caller is the place's live owner; else the refusal:
 *  nobody owns it → claim_required, an editor → owner_only, anyone else →
 *  place_managed_by_owner. */
export function ownerGate(seats: readonly ManagerRow[], userId: string, nowMs: number): Response | null {
  const live = seats.filter((s) => isLiveManager(s, nowMs));
  const owners = live.filter((s) => s.role === "owner");
  if (owners.some((s) => s.consumer_id === userId)) return null;
  if (owners.length === 0) return claimRequired();
  if (live.some((s) => s.consumer_id === userId)) return ownerOnly();
  return placeManagedByOwner();
}

/** The body's upgrade flow when it is the caller's own on this place, else
 *  null (logged). Never refuses the sale. */
async function acceptedFlow(deps: SubscriptionDoorDeps, start: RefillStart, userId: string, door: string): Promise<string | null> {
  const flowId = parseUpgradeFlow(start.flowId);
  if (!flowId || !deps.funnel) return null;
  const check = await deps.funnel.check(flowId, userId, start.placeId);
  if (check === "ok") return flowId;
  console.log(`[${door}] flow_refused`, JSON.stringify({ flow_id: flowId, place_id: start.placeId, code: check }));
  return null;
}

// ── The start ──────────────────────────────────────────────────────────────

/** The Checkout url, the upgrade's answer, or a refusal. */
export async function startPremierSubscription(
  deps: SubscriptionDoorDeps,
  user: Pick<AuthedUser, "id" | "email">,
  start: RefillStart,
  door: string,
): Promise<Response> {
  const userId = user.id;
  const tier = start.tier;

  if (start.priceKey !== undefined && start.priceKey !== null && start.priceKey !== "default") {
    return json({ ok: false, code: "price_key_not_default", error: "Premier has one price everywhere: price_key must be \"default\"." }, 400);
  }
  if (typeof start.partnerCode === "string" && start.partnerCode.trim() !== "") {
    return json({ ok: false, code: "partner_codes_off", error: "Partner codes don't apply to Premier." });
  }

  const check = await deps.place(start.placeId, tier);
  if (check.result !== "ok" && PLACE_REFUSALS.has(check.code ?? "")) {
    return json({ ok: false, code: check.code, error: REFILL_REFUSED[check.code!] }, 200);
  }

  // Only the verified owner changes the tier (MESITA-6467): an unclaimed
  // place is claimed first; a place someone else runs offers nothing.
  const seats = await deps.seats(start.placeId);
  const nowMs = deps.now();
  const gate = ownerGate(seats, userId, nowMs);
  if (gate) return gate;

  if (!deps.stripe) return json(keyNotConfigured((deps.missingKeyVar ?? missingStripeKeyVar)()), 503);

  const packEnd = await deps.store.packEndsAt(start.placeId);
  if (packEnd) return packActive(packEnd);

  // One active row per place. A second start is answered from the row.
  const active = await deps.store.activeRow(start.placeId);
  if (active && (active.status === "active" || active.status === "past_due")) {
    if (tier === 2 && active.tier === 1) return await upgradeToMax(deps, active, userId, seats);
    return alreadyActive();
  }
  // An owner's take-over open or scheduled (MESITA-6601): a new
  // subscription would bill a year the take-over bills too, and the
  // take-over's start would retire it in the database only. Refused before
  // any Stripe call, as upgradeToMax does.
  const takeOver = await deps.takeOver(start.placeId);
  if (takeOver) return takeOverScheduled(null, takeOver.payer_id === userId);
  if (active) {
    const answer = await answerReservation(deps, active, userId, tier);
    if (answer !== "clear") return answer;
  }

  let pack: Record<RefillTier, number>;
  try {
    pack = await deps.prices();
  } catch (err) {
    console.error(`[${door}] prices_unavailable`, JSON.stringify({ place_id: start.placeId, error: err instanceof Error ? err.message : String(err) }));
    return json(PRICES_UNREADABLE, 503);
  }
  const cents = pack[tier];
  let read: CatalogRead | null = null;
  try {
    read = await deps.catalog(tier, cents);
  } catch (err) {
    console.warn(`[${door}] catalog_price_missing`, JSON.stringify({ price_key: TIER_PRICE_KEY[tier], why: "read_failed", error: String(err) }));
  }
  if (read && !read.ok) {
    console.warn(`[${door}] catalog_price_missing`, JSON.stringify({ price_key: TIER_PRICE_KEY[tier], why: read.stale ? "stale" : "none" }));
  }
  const line = subscriptionLine(read, tier, cents);
  console.log(`[${door}] priced`, JSON.stringify({ place_id: start.placeId, tier, kind: "subscription", charge_cents: cents, catalog: read?.ok === true }));

  // The customer before the reservation: a failure here leaves nothing behind.
  const customer = await deps.customer(userId, user.email ?? null);

  const expiresAtSec = Math.floor(deps.now() / 1000) + CHECKOUT_TTL_SEC;
  const expiresAt = new Date(expiresAtSec * 1000).toISOString();
  const funnelFlowId = await acceptedFlow(deps, start, userId, door);
  const inserted = await deps.store.insertReservation({
    placeId: start.placeId,
    payerId: userId,
    tier,
    flowId: crypto.randomUUID(),
    expiresAt,
    livemode: deps.livemode,
    funnelFlowId,
  });
  if (!inserted.ok) {
    // Another start won the index between our read and our insert.
    const winner = await deps.store.activeRow(start.placeId);
    return alreadyActive(winner && winner.status === "pending_checkout" ? winner.expires_at : null);
  }
  const row = inserted.row;
  const flowId = row.flow_id ?? row.id;
  const params = subscriptionCheckoutParams({
    customer,
    row,
    payerId: userId,
    placeName: check.name ?? "Mesita place",
    returnUrl: start.returnUrl,
    expiresAtSec,
    line,
  });

  const stripe = deps.stripe;
  const timeoutMs = deps.createTimeoutMs ?? CREATE_TIMEOUT_MS;
  for (let attempt = 0; attempt <= MAX_CREATE_RETRIES; attempt++) {
    let session: Record<string, unknown> | null = null;
    try {
      session = await stripe("POST", "checkout/sessions", params, { idempotencyKey: row.id, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (isRefusal(err)) {
        await deps.store.release(row.id);
        console.error(`[${door}] checkout_refused`, JSON.stringify({ flow_id: flowId, status: err.httpStatus, code: err.code }));
        return createFailed(flowId, err.httpStatus === 429);
      }
      console.error(`[${door}] checkout_unknown`, JSON.stringify({ flow_id: flowId, attempt, error: String(err) }));
      if (attempt === 0) await deps.store.markUnknown(row.id);
      // Did Stripe make it anyway? Look before sending it again.
      try {
        session = await findSessionByFlow(deps, row, customer);
      } catch (listErr) {
        console.error(`[${door}] reconcile_failed`, JSON.stringify({ flow_id: flowId, error: String(listErr) }));
      }
      if (!session) continue;
    }
    const sessionId = String(session.id ?? "");
    if (await deps.store.setSession(row.id, sessionId, expiresAt)) {
      if (funnelFlowId && deps.funnel) await deps.funnel.step(funnelFlowId, userId, "checkout_started", start.placeId);
      return json({ ok: true, url: session.url, mode: "subscription", flow_id: flowId, expires_at: expiresAt });
    }
    // The reservation was released meanwhile: a payment here would land on
    // no row, so the session is closed instead.
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error(`[${door}] expire_failed`, JSON.stringify({ flow_id: flowId, session_id: sessionId, error: String(err) }));
    }
    return createFailed(flowId, true);
  }
  // No verdict after the retries: the row stays `unknown` (active) until a
  // later start, or the cron net, finds the session or releases it.
  return createFailed(flowId, true);
}
