// Premier subscriptions: what Stripe's events mean (MESITA-6463, pricing plan
// step 2, part 3 of 5). platform-events.ts dispatches every event of
// mesita_kind `premier_subscription` here, behind its replay guard
// (stripe_platform_events); cron-premier-sync runs settleDueReservations as
// the net; consumer-account-delete runs turnOffPayerRenewals.
//
// One rule for every event: the payload only NAMES the subscription. Its
// state is read back from Stripe and handed whole to
// premier_subscription_sync (premier-subscriptions.ts, the one writer), which
// locks the row FOR UPDATE and rewrites it. Events in any order, delivered
// any number of times, land the same row.
//
//   checkout.session.completed   the reservation → active (scheduled for an
//                                owner's take-over); a second live row for the
//                                place → refunded in full, refunded_duplicate
//   checkout.session.expired     the reservation is deleted
//   customer.subscription.*      rewrite status, tier, period, renewal
//   invoice.paid · .payment_failed   the same, read through the invoice's
//                                parent.subscription_details
//   charge.refunded              a refund reaching the Premier line ends the
//                                subscription now; a smaller one changes nothing
//   charge.dispute.created       any dispute ends it now
//   (either, on the Pro → Max proration invoice, billing_reason
//   subscription_update: recorded only, the paid Pro year never ends;
//   MESITA-6481)
//
// A failed renewal (MESITA-6472): Stripe's past_due keeps the tier while it
// retries; its cancel after the last retry drops it. Each is told once to
// the payer (push + Me › Notifications) and to an owner who is not the payer
// (the Mesita email outbox), by subscription-notices.ts, after the row is
// written.
//
// A guest's subscription that ends on a claimed place with no take-over
// scheduled (MESITA-6479, too little time left for one, or none asked for):
// the owner is offered the place once (Me › Notifications + push), by
// subscription-notices.ts, after the row is written. The place stays
// Standard until the owner subscribes through the normal Checkout.
//
// An owner's take-over (MESITA-6468, take-over-start.ts) lands as
// `scheduled`; its Checkout names the payer's row (take_over_of), whose
// renewal is made sure to be off at Stripe, so the year is never billed
// twice. When it turns active, premier_subscription_sync retires the payer's
// row first, whichever event comes first.
//
// The charge of a subscription invoice carries no metadata, and on this
// account's API version neither charge.invoice nor invoice.subscription
// exists: the charge's PaymentIntent → invoice_payments → the invoice →
// invoice.parent.subscription_details.subscription.
//
// Our reservation row decides place and payer; the metadata only
// cross-checks (a disagreement is 200 metadata_mismatch, nothing written).
// Answers that are a 200 but not a clean success carry error_code and
// error_detail (ids only), which handlePlatformEvent stores on the event row.

import { isStripeGone, type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { isUuid } from "../places/place-id.ts";
import type { SubscriptionEventStore, SubscriptionRow } from "./premier-subscriptions.ts";
import { RENEWAL_BEFORE_UPGRADE } from "./subscription-checkout.ts";
import { applySubscription, type SubDeps } from "./subscription-apply.ts";
import { isPremierMeta, metaOf, mismatch, noted, type Obj, ok, subscriptionMetaOfInvoice, subscriptionOfInvoice } from "./subscription-state.ts";

/** A reservation past its Checkout's expiry by this much is the cron's. */
const SETTLE_GRACE_MS = 5 * 60 * 1000;
/** An `unknown` row this old is reconciled by the cron. */
export const UNKNOWN_AFTER_MS = 2 * 60 * 1000;

// ── The events ─────────────────────────────────────────────────────────────

/** checkout.session.completed · checkout.session.expired of a Premier
 *  Checkout. The session is read back; the payload only names it. */
export async function premierSessionEvent(deps: SubDeps, eventId: string, type: string, payload: Obj): Promise<EventAnswer> {
  const meta = metaOf(payload);
  const sessionId = stripeObjectId(payload.id);
  if (!sessionId) return { status: 200, body: { ok: true, ignored: "not_mesita" } };
  const row = (isUuid(meta.reservation_id) ? await deps.subs.byId(meta.reservation_id) : null) ?? await deps.subs.bySession(sessionId);
  if (row && mismatch(row, meta)) {
    return noted("metadata_mismatch", {
      row_id: row.id,
      session_id: sessionId,
      row_place_id: row.place_id,
      row_payer_id: row.payer_id,
      meta_place_id: meta.place_id ?? null,
      meta_payer_id: meta.payer_id ?? null,
    });
  }
  if (row && row.livemode !== deps.livemode) return { status: 200, body: { ok: true, ignored: "livemode" } };

  if (type === "checkout.session.expired") {
    if (!row) return ok({ session_id: sessionId, outcome: "already_released" });
    const released = await deps.subs.expire(row.id, sessionId);
    return ok({ row_id: row.id, outcome: released ? "released" : "unchanged", status: row.status });
  }

  const session = await deps.stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.status !== "complete") return ok({ session_id: sessionId, outcome: "not_complete" });
  const subId = stripeObjectId(session.subscription);
  if (!subId) throw new Error(`session ${sessionId} is complete with no subscription`);
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  if (!row && !isUuid(metaOf(sub).reservation_id)) {
    // The subscription carries the Checkout's metadata; the session's
    // reservation names the row when the subscription's does not.
    (sub as Obj).metadata = { ...meta, ...metaOf(sub) };
  }
  return await applySubscription(deps, eventId, sub, { sessionId, row });
}

/** customer.subscription.updated · .deleted: the subscription read back. */
export async function premierSubscriptionEvent(deps: SubDeps, eventId: string, payload: Obj): Promise<EventAnswer | null> {
  if (!isPremierMeta(metaOf(payload))) return null;
  const subId = stripeObjectId(payload.id);
  if (!subId) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  return await applySubscription(deps, eventId, sub);
}

/** invoice.paid · invoice.payment_failed: the invoice's subscription, read
 *  back. A renewal paid moves the period on (and past_due back to active); a
 *  failed one is Stripe's past_due, the tier kept. */
export async function premierInvoiceEvent(deps: SubDeps, eventId: string, payload: Obj): Promise<EventAnswer | null> {
  if (!isPremierMeta(subscriptionMetaOfInvoice(payload))) return null;
  const subId = subscriptionOfInvoice(payload);
  if (!subId) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  return await applySubscription(deps, eventId, sub);
}

// ── The cron net ───────────────────────────────────────────────────────────

/** The session a reservation opened, found among its payer's sessions by
 *  metadata.flow_id when the row holds no id (a create that timed out).
 *  admin-premier-ops reads it too (release_reservation, resync). */
export async function sessionOf(deps: SubDeps, row: SubscriptionRow): Promise<Obj | null> {
  if (row.stripe_checkout_session_id) {
    try {
      return await deps.stripe("GET", `checkout/sessions/${encodeURIComponent(row.stripe_checkout_session_id)}`);
    } catch (err) {
      if (isStripeGone(err)) return null;
      throw err;
    }
  }
  const customer = row.payer_id ? await deps.subs.customerOf(row.payer_id, row.livemode) : null;
  if (!customer || !row.flow_id) return null;
  const list = await deps.stripe("GET", "checkout/sessions", { customer, limit: 20 });
  return ((list.data ?? []) as Obj[]).find((s) => metaOf(s).flow_id === row.flow_id) ?? null;
}

/** cron-premier-sync's net under the webhook: reservations past their
 *  Checkout's expires_at + 5 minutes, and `unknown` rows two minutes old, are
 *  settled from Stripe: a paid session lands as checkout.session.completed
 *  would, any other is closed and its row deleted. A lost
 *  checkout.session.expired frees the place within one run. */
export async function settleDueReservations(deps: SubDeps, limit: number): Promise<{ settled: number; released: number; failed: number }> {
  const counts = { settled: 0, released: 0, failed: 0 };
  const rows = await deps.subs.dueReservations(
    new Date(deps.nowMs - SETTLE_GRACE_MS).toISOString(),
    new Date(deps.nowMs - UNKNOWN_AFTER_MS).toISOString(),
    deps.livemode,
    limit,
  );
  for (const row of rows) {
    try {
      const session = await sessionOf(deps, row);
      if (session?.status === "complete" && stripeObjectId(session.subscription)) {
        const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(stripeObjectId(session.subscription)!)}`);
        const answer = await applySubscription(deps, `cron-premier-sync-${row.id}`, sub, { sessionId: stripeObjectId(session.id), row });
        if (answer.status === 200) counts.settled++;
        continue;
      }
      const expiresMs = typeof session?.expires_at === "number" ? session.expires_at * 1000 : 0;
      if (session?.status === "open") {
        if (expiresMs > deps.nowMs) continue; // an `unknown` row's Checkout still open: its payer may finish
        try {
          await deps.stripe("POST", `checkout/sessions/${encodeURIComponent(String(session.id))}/expire`);
        } catch {
          continue; // paid in the last second: the next run reads it complete
        }
      }
      if (await deps.subs.expire(row.id, stripeObjectId(session?.id) ?? row.stripe_checkout_session_id)) counts.released++;
    } catch (err) {
      counts.failed++;
      console.error("[premier-subscription] settle_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
    }
  }
  return counts;
}

// ── A payer closes their account ───────────────────────────────────────────

type RenewalsOff = { ok: true; turnedOff: number } | { ok: false; status: 500 | 503; code: string; error: string };

/** Before the account's tombstone: every Premier subscription the guest pays
 *  stops renewing (Stripe first, then the row); each paid year runs to its
 *  end, so the place keeps its tier until then. A Stripe that cannot be
 *  reached refuses the close, as Mesita One's cancel does. */
export async function turnOffPayerRenewals(
  subs: SubscriptionEventStore,
  stripeFor: (livemode: boolean) => StripeCall | null,
  payerId: string,
): Promise<RenewalsOff> {
  let rows: SubscriptionRow[];
  try {
    rows = await subs.renewingOf(payerId);
  } catch (err) {
    return { ok: false, status: 500, code: "premier_read", error: String(err) };
  }
  let turnedOff = 0;
  for (const row of rows) {
    if (row.stripe_subscription_id) {
      const stripe = stripeFor(row.livemode);
      if (!stripe) {
        return { ok: false, status: 503, code: "stripe_unavailable", error: "We couldn't turn off your Premier renewal right now, so your account is still open. Try again later." };
      }
      try {
        // The renewal the webhook reads after Pro → Max goes off with it
        // (MESITA-6488), as writeRenewal writes it: an upgrade paid after the
        // close never re-arms a closed account's card.
        await stripe("POST", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, {
          cancel_at_period_end: true,
          metadata: { [RENEWAL_BEFORE_UPGRADE]: "off" },
        }, {
          idempotencyKey: `premier-payer-closed-v2-${row.id}`,
        });
      } catch (err) {
        if (!isStripeGone(err)) {
          console.error("[premier-subscription] payer_renewal_off_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
          return { ok: false, status: 503, code: "stripe_unavailable", error: "We couldn't turn off your Premier renewal right now, so your account is still open. Try again later." };
        }
      }
    }
    try {
      await subs.renewalOff(row.id);
    } catch (err) {
      return { ok: false, status: 500, code: "premier_write", error: String(err) };
    }
    turnedOff++;
  }
  return { ok: true, turnedOff };
}
