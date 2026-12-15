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
//      catalog_price_missing (as the add checkout does, MESITA-6460)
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

import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isStripeRefusal } from "../integrations/stripe/stripe.ts";
import { PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { type CatalogRead, keyNotConfigured, missingStripeKeyVar } from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC } from "./boost.ts";
import { type RefillStart, type RefillTier, REFILL_REFUSED } from "./premier-purchase.ts";
import { parseUpgradeFlow } from "./upgrade-funnel.ts";
import {
  alreadyActive,
  CREATE_TIMEOUT_MS,
  createFailed,
  MAX_CREATE_RETRIES,
  ownerGate,
  packActive,
  type SubscriptionDoorDeps,
  subscriptionCheckoutParams,
  subscriptionLine,
  takeOverScheduled,
  TIER_PRICE_KEY,
} from "./subscription-checkout.ts";
import { answerReservation, findSessionByFlow } from "./subscription-reservation.ts";
import { upgradeToMax } from "./subscription-upgrade.ts";

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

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
      if (isStripeRefusal(err)) {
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
