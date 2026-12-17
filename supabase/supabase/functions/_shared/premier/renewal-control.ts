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
//       card is taken (the webhook, subscription-apply.ts). Billing starts
//       on that date; when it turns active, premier_subscription_sync
//       retires the payer's row first, in the same transaction. No refund,
//       no mid-period change: an owner who wants Max picks Max here, from
//       the period end. A period end under 49 hours away (Stripe's 48-hour
//       trial minimum, plus an hour for the Checkout to be paid,
//       TAKE_OVER_MIN_MS in take-over-start.ts) is refused 409
//       take_over_too_late: the owner turns renewal off and subscribes once
//       the payer's year ends.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import type { ManagerRow } from "../business/place-access.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, stripeClient } from "../integrations/stripe/stripe.ts";
import { flagOn } from "../core/flags.ts";
import { refillSeats } from "./refill-checkout.ts";
import { isUuid } from "../places/place-id.ts";
import { premierPackForCharge } from "../pricing/platform-prices.ts";
import { keyNotConfigured, missingStripeKeyVar, readCatalogPrice } from "../pricing/stripe-catalog.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { checkRefill, isSoldTier } from "./premier-purchase.ts";
import { renewalStore, type SubscriptionRow } from "./premier-subscriptions.ts";
import { TIER_PRICE_KEY } from "./subscription-checkout.ts";
import { placeManagedByOwner } from "./upgrade-funnel.ts";
import { liveOwnerOf, noSubscription, notAvailable, notPayer, payerOnly, placeState, refuse, type RenewalDeps, takeOverScheduled, writeRenewal } from "./renewal-core.ts";
import { cancelUnpaid, neverPaid } from "./renewal-unpaid.ts";
import { answerTakeOverCancel } from "./take-over-cancel.ts";
import { takeOver } from "./take-over-start.ts";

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

// ── Who controls renewal ───────────────────────────────────────────────────

/** Pure. null when the caller may make this change: the payer turning
 *  renewal OFF, always (MESITA-6482: a cardholder can always stop future
 *  charges on their own card); otherwise the place's live owner, else
 *  (nobody owns it) the payer. Else the refusal: a payer of a claimed place
 *  turning renewal on, or anyone else on it → place_managed_by_owner; anyone
 *  but the payer on an unclaimed place → payer_only. */
function renewalGate(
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

// ── Renewal on or off ──────────────────────────────────────────────────────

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

// ── The door ───────────────────────────────────────────────────────────────

/** Body: { place_id, action: renewal_on | renewal_off | take_over, tier?
 *  (take_over: 1 Premier; 2, the retired Max, answers tier_retired),
 *  return_url? (take_over) }. */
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
  if (tier !== 1 && tier !== 2) return refuse("tier_invalid", "tier must be 1 (Premier)", 400);
  // MESITA-7008: a take-over is a purchase, so it sells only what the starts sell.
  if (!isSoldTier(tier)) return refuse("tier_retired", "Premier is the one plan; Max is not sold", 400);
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return refuse("return_url_invalid", "return_url is not a Mesita address", 400);
  }
  return await takeOver(deps, user, placeId, tier, returnUrl, door);
}
