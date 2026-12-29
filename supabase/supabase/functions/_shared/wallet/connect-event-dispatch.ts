// What each handled Connect event does once the account is a place's and the
// replay guard let it through (MESITA-3305), split out of connect-events.ts
// (MESITA-7039). Every failure throws or answers 500, so the entry forgets
// the event and Stripe retries.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { putApprovedLimitLive } from "../business/credit-line-go-live.ts";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { sendCreditArrivedPush } from "./credit-push.ts";
import { snapshotFromStripe, updateAccountByStripeId } from "../business/payments.ts";
import { correctFeeMark, purchasesByPaymentIntent, purchaseStore, recheckLimitAfterCredit, recordPayWith } from "./purchase-pi.ts";
import { expireOpenPurchase } from "./purchases.ts";
import { registerAndStamp } from "../business/pm-domains.ts";
import { releasePayment, settlePaidPayment } from "../bills/settle-payment.ts";
import { type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { billStripeFeeStore, recordStripeFee, stripeFeeStore } from "./stripe-fee.ts";
import { availableAtFor, type CreditPart } from "./wallet.ts";
import { type ConnectEvent, type EventAnswer, type EventDeps, failed, ignored } from "./connect-event-shape.ts";
import { feeReturned, goneCents, paymentForIntent, paymentIntentOf, refundGone, resolveSession, rowByPaymentIntent, sessionNotOurs } from "./connect-event-ledger.ts";
import { disputeHold, type DisputedPurchase, disputeStatusNow, flagVoucherDispute, lostDisputeCents } from "./connect-event-dispute.ts";
import { QUICK, settleQuick } from "./quick-settle.ts";
import { isUuid } from "../places/place-id.ts";

export async function dispatch(
  deps: EventDeps,
  event: ConnectEvent,
  acct: { place_id: string; last_event_created: number | null },
  tag: string,
): Promise<EventAnswer> {
  const obj = event.data?.object ?? {};
  const { admin } = deps;

  switch (event.type) {
    case "checkout.session.completed": {
      if (sessionNotOurs(obj)) return ignored("not_mesita");
      const row = await resolveSession(admin, obj);
      if (!row) {
        // Ours by account, not by any row: Stripe retries while the id is
        // being stored; the cron is the floor under it.
        console.error("[connect-events] unresolved_session", tag, String(obj.id ?? ""));
        return failed(event, "unresolved_session", `no ledger row for ${String(obj.id ?? "")}`);
      }
      const quick = row.kind === "purchase" ? await quickEvent(deps, event, row.id, obj.id) : null;
      if (quick) return quick;
      if (obj.payment_status !== "paid") {
        console.log("[connect-events] completed_unpaid", tag, row.id);
        return { status: 200, body: { ok: true, ignored: "unpaid", [`${row.kind}_id`]: row.id } };
      }
      const pi = paymentIntentOf(obj);
      if (row.kind === "payment") {
        const outcome = await settlePaidPayment(admin, row.id, pi);
        return { status: 200, body: { ok: true, payment_id: row.id, outcome } };
      }
      const { data, error } = await admin.rpc("wallet_credit_purchase", {
        p_purchase_id: row.id,
        p_payment_intent: pi,
        p_available_at: availableAtFromSession(obj, event.created, undefined, "paid"),
        p_bonus_available_at: availableAtFromSession(obj, event.created, undefined, "bonus"),
      });
      if (error) throw new Error(`wallet_credit_purchase: ${error.message}`);
      const res = data as { ok?: boolean; outcome?: string; code?: string } | null;
      if (!res?.ok) throw new Error(`wallet_credit_purchase: ${res?.code ?? "unknown"}`);
      // MESITA-5806: the place's open Monitor shows the new voucher.
      if (res.outcome !== "already_paid") {
        await tellPlace(admin, "voucher", row.id);
        // MESITA-5757: the guest's phone hears that the credit arrived.
        runInBackground(sendCreditArrivedPush(admin, res));
        // MESITA-5134: the Credits Limit again, as on every credit path.
        await recheckLimitAfterCredit(admin, row.id);
      }
      // MESITA-5603: Stripe's own fee on the charge, by the one writer.
      if (pi) await recordStripeFee(stripeFeeStore(admin), deps.stripe, { paymentIntent: pi, account: event.account as string });
      return { status: 200, body: { ok: true, purchase_id: row.id, outcome: res.outcome ?? "credited" } };
    }

    case "checkout.session.expired": {
      if (sessionNotOurs(obj)) return ignored("not_mesita");
      const row = await resolveSession(admin, obj);
      if (!row) {
        console.log("[connect-events] expired_unknown", tag, String(obj.id ?? ""));
        return { status: 200, body: { ok: true, ignored: "unknown_session" } };
      }
      const quick = row.kind === "purchase" ? await quickEvent(deps, event, row.id, obj.id) : null;
      if (quick) return quick;
      if (row.kind === "payment") {
        await releasePayment(admin, row.id, "expired");
        return { status: 200, body: { ok: true, payment_id: row.id, outcome: "expired" } };
      }
      const { error } = await expireOpenPurchase(admin, row.id);
      if (error) throw new Error(`wallet_expire: ${error.message}`);
      return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "expired" } };
    }

    case "charge.refunded": {
      const pi = paymentIntentOf(obj);
      const amountRefunded = typeof obj.amount_refunded === "number" ? obj.amount_refunded : null;
      if (!pi || amountRefunded === null) {
        console.log("[connect-events] refund_shape", tag);
        return { status: 200, body: { ok: true, ignored: "refund_shape" } };
      }
      const row = await rowByPaymentIntent(admin, pi);
      if (!row) {
        const quick = await quickCharge(deps, event, obj);
        if (quick) return quick;
        console.log("[connect-events] refund_unknown", tag, pi);
        return { status: 200, body: { ok: true, ignored: "unknown_charge" } };
      }
      // A refund after a lost dispute: Stripe's amount_refunded does not
      // count what the dispute took, so the ledger adds it back, or the
      // refund would read as already applied (MESITA-3460).
      const chargeId = stripeObjectId(obj.id);
      const lost = obj.disputed === true && chargeId ? await lostDisputeCents(deps.stripe, event.account as string, chargeId) : 0;
      // On a charge with no fee at it, the refund RPC also writes the
      // refunded share of Mesita's fee (MESITA-3461).
      const res = await refundGone(admin, row, pi, goneCents(obj, amountRefunded, lost));
      // MESITA-5609: on a charge that carried the fee, what Stripe returned
      // of it, whoever made the refund: Mesita's own returned its share, one
      // made on the place's Stripe account returned none. After the refund
      // RPC and on every delivery, so a retry still records it.
      const fee = await feeReturned(deps, row, pi, obj.application_fee);
      // MESITA-5806: the place's open Monitor shows the refund.
      if ((res.outcome ?? "applied") === "applied") await tellPlace(admin, row.kind === "purchase" ? "voucher" : "payment", row.id);
      return {
        status: 200,
        body: {
          ok: true,
          [`${row.kind}_id`]: row.id,
          outcome: res.outcome ?? "applied",
          status: res.status ?? null,
          ...(res.basket ? { basket: res.basket } : {}),
          ...fee,
        },
      };
    }

    case "charge.dispute.created":
    case "charge.dispute.closed": {
      let disputeStatus = typeof obj.status === "string" ? obj.status : null;
      const chargeId = stripeObjectId(obj.charge);
      // MESITA-5138: a dispute object carries its own payment_intent; flag
      // every voucher purchase sharing it with Stripe's status, whatever it
      // is — this runs before the early return below, so Admin sees it the
      // moment it opens, win or lose.
      const disputePi = paymentIntentOf(obj);
      const disputeId = typeof obj.id === "string" && obj.id ? obj.id : null;
      const purchases = disputePi ? await purchasesByPaymentIntent<DisputedPurchase>(admin, disputePi, "id, amount_cents, voucher, paid_by") : [];
      // MESITA-8110: a late "opened" after the dispute ended holds nothing.
      let over = false;
      if (event.type === "charge.dispute.created" && disputeId && purchases.some((p) => p.paid_by === QUICK)) {
        ({ status: disputeStatus, over } = await disputeStatusNow(deps.stripe, event.account as string, disputeId));
      }
      if (disputeStatus) await flagVoucherDispute(admin, purchases, disputeStatus, event.created);
      // MESITA-5578: the hold on the guest's credit, only where the dispute's
      // PaymentIntent names a purchase of ours (a bill's payment holds none).
      const holdPi = disputeId && disputePi && purchases.length > 0 ? disputePi : null;
      if (event.type === "charge.dispute.created" || disputeStatus !== "lost") {
        // Opened, won or warning_closed: Stripe holds the money; no credit
        // moves here. Opened holds the guest's credit; closed gives it back.
        const hold = holdPi && !over
          ? await disputeHold(admin, disputeId as string, holdPi, event.type === "charge.dispute.created" ? undefined : "released")
          : null;
        console.log("[connect-events] dispute_logged", tag, chargeId ?? "", disputeStatus ?? "", hold ? JSON.stringify(hold) : "");
        return {
          status: 200,
          body: {
            ok: true,
            outcome: "dispute_logged",
            dispute_status: disputeStatus,
            ...(hold ? { hold: hold.outcome ?? null, held_cents: hold.held_cents ?? 0 } : {}),
          },
        };
      }
      const disputed = typeof obj.amount === "number" ? obj.amount : null;
      if (!chargeId || disputed === null) {
        // Lost, with nothing to reverse by: the dispute is over, so is its hold.
        if (holdPi) await disputeHold(admin, disputeId as string, holdPi, "ended");
        console.log("[connect-events] dispute_shape", tag);
        return { status: 200, body: { ok: true, ignored: "dispute_shape" } };
      }
      // Stripe does not order events: the charge's amount_refunded is read
      // now, never the stored baseline. A read failure throws (500, retried).
      const charge = await deps.stripe("GET", `charges/${encodeURIComponent(chargeId)}`, undefined, { stripeAccount: event.account as string });
      const pi = paymentIntentOf(obj) ?? paymentIntentOf(charge);
      const row = pi ? await rowByPaymentIntent(admin, pi) : null;
      if (!row) {
        const quick = await quickCharge(deps, event, charge);
        if (quick) return quick;
        console.log("[connect-events] dispute_unmatched", tag, chargeId, pi ?? "");
        return ignored("dispute_unmatched");
      }
      const refunded = typeof charge.amount_refunded === "number" ? charge.amount_refunded : 0;
      const res = await refundGone(admin, row, pi as string, goneCents(charge, refunded, disputed), "dispute_lost");
      // MESITA-5578: the reversal first (it reads Available, which a hold
      // does not lower), then the hold ends: the held credit is never
      // spendable in between, and the guest never loses it twice.
      // MESITA-5644: a death between the two freezes nothing (the reversal
      // lowered what the hold covers) and Stripe's retry ends the hold.
      if (disputeId && row.kind === "purchase") await disputeHold(admin, disputeId, pi as string, "ended");
      // MESITA-5609: a lost dispute returns no application fee; the ledger
      // keeps what Stripe says it returned (an earlier refund's share, or 0).
      // MESITA-5839: read only after the hold has ended, so a failed fee read
      // never keeps the guest's credit held. It still answers 500; Stripe's
      // retry runs the reversal and the end of the hold again (both
      // replay-safe: no-ops the second time) and records the fee.
      const fee = await feeReturned(deps, row, pi as string, charge.application_fee);
      return {
        status: 200,
        body: {
          ok: true,
          [`${row.kind}_id`]: row.id,
          outcome: res.outcome ?? "applied",
          status: res.status ?? null,
          reason: "dispute_lost",
          ...(res.basket ? { basket: res.basket } : {}),
          ...fee,
        },
      };
    }

    case "payment_intent.amount_capturable_updated": {
      // MESITA-3856: the bank held a guest's card. No card pays a bill since
      // MESITA-4708 (and MESITA-5452 dropped the tab that held one), so the
      // hold is kept like any payment's and the settle reads it.
      const meta = (obj.metadata ?? {}) as Record<string, unknown>;
      const piId = typeof obj.id === "string" ? obj.id : null;
      if (meta.mesita_kind !== "wallet_payment" || !piId) return ignored("not_mesita");
      const row = await paymentForIntent(admin, meta, piId);
      if (!row) return ignored("unknown_payment");
      return { status: 200, body: { ok: true, payment_id: row.id, outcome: "held_keep" } };
    }

    case "payment_intent.succeeded":
    case "payment_intent.canceled":
    case "payment_intent.payment_failed": {
      // The place's own sales arrive on the same endpoint: only Mesita's
      // payments carry mesita_kind; anything else is acknowledged, never a
      // 500 (Stripe disables an endpoint that keeps failing).
      const meta = (obj.metadata ?? {}) as Record<string, unknown>;
      const piId = typeof obj.id === "string" ? obj.id : null;
      if (meta.mesita_kind === "wallet_voucher" && piId) return await voucherIntent(admin, deps.stripe, event, obj, meta, piId, tag);
      if (meta.mesita_kind !== "wallet_payment" || !piId) return ignored("not_mesita");
      const row = await paymentForIntent(admin, meta, piId);
      if (!row) {
        console.log("[connect-events] pi_unknown", tag, piId);
        return ignored("unknown_payment");
      }
      if (event.type === "payment_intent.payment_failed") {
        // A decline leaves the PI requires_payment_method: the guest may try
        // again; the cron cancels it after ten minutes and frees the credit.
        const err = (obj.last_payment_error ?? {}) as Record<string, unknown>;
        console.log("[connect-events] pi_failed", tag, row.id, String(err.code ?? err.decline_code ?? ""));
        return { status: 200, body: { ok: true, payment_id: row.id, outcome: "payment_failed_logged" } };
      }
      if (event.type === "payment_intent.succeeded") {
        // Only a charge from before MESITA-8096: no new one is made for a bill.
        const outcome = await settlePaidPayment(admin, row.id, piId);
        // MESITA-6656: Stripe's own fee on the bill's charge, by the one
        // writer, for Business › Payments' Bill row. Never throws.
        await recordStripeFee(billStripeFeeStore(admin), deps.stripe, { paymentIntent: piId, account: event.account as string });
        return { status: 200, body: { ok: true, payment_id: row.id, outcome } };
      }
      // Canceled: a Checkout's own PI is checkout.session.expired's to release.
      if (row.sessionId) return { status: 200, body: { ok: true, payment_id: row.id, ignored: "checkout_owns_it" } };
      await releasePayment(admin, row.id, "failed", "pi_canceled");
      return { status: 200, body: { ok: true, payment_id: row.id, outcome: "released" } };
    }

    case "account.updated": {
      // Stripe does not order delivery: an older event than the last one
      // applied is acknowledged and ignored. Two events in the same second
      // cannot be ordered by `created`, so on a tie the account is read from
      // Stripe now and that snapshot applied .
      const created = event.created ?? 0;
      const tied = acct.last_event_created !== null && created === acct.last_event_created;
      if (acct.last_event_created !== null && created < acct.last_event_created) {
        console.log("[connect-events] account_stale", tag);
        return { status: 200, body: { ok: true, ignored: "stale_account_event" } };
      }
      const account = tied ? await deps.stripe("GET", `accounts/${event.account as string}`) : obj;
      // livemode is the key's universe, never the event's: the row keeps it.
      const { livemode: _mode, ...snapshot } = snapshotFromStripe(account, deps.livemode);
      const { error } = await updateAccountByStripeId(admin, event.account as string, { ...snapshot, last_event_created: created, updated_at: new Date().toISOString() });
      if (error) throw new Error(`account_update: ${error.message}`);
      // MESITA-4384: an account that can charge gets mesita.ai as an Apple
      // Pay / Google Pay domain. After the snapshot write and never blocking
      // it: a failure is logged and express-pay-setup repairs it later.
      if (snapshot.charges_enabled) {
        await registerAndStamp(admin, deps.stripe, {
          placeId: acct.place_id,
          accountId: event.account as string,
          livemode: deps.livemode,
        }).catch((err) => console.error("[connect-events] express_domains_failed", JSON.stringify({ place_id: acct.place_id, error: String(err).slice(0, 200) })));
        // MESITA-7407: a balance limit Mesita approved before Stripe was ready
        // goes live now. A failure is logged and never blocks the snapshot:
        // the Payments page's read is the safety net.
        await putApprovedLimitLive(admin, acct.place_id as string, { stripe: deps.stripe })
          .catch((err) => console.error("[connect-events] balance_limit_failed", JSON.stringify({ place_id: acct.place_id, error: String(err).slice(0, 200) })));
      }
      return { status: 200, body: { ok: true, place_id: acct.place_id, outcome: "account_updated" } };
    }
  }
  return ignored("unhandled");
}

/** A Quick Checkout purchase's event, answered by its one settle step
 *  (MESITA-8110); null when the purchase is not a Quick one. An event that
 *  does not match it is acknowledged and writes nothing. */
async function quickEvent(deps: EventDeps, event: ConnectEvent, purchaseId: string, sessionId?: unknown): Promise<EventAnswer | null> {
  const outcome = await settleQuick(deps, purchaseId, {
    account: event.account,
    ...(typeof sessionId === "string" ? { sessionId } : {}),
  });
  if (outcome === "not_quick") return null;
  return { status: 200, body: { ok: true, purchase_id: purchaseId, ...(outcome === "ignored" ? { ignored: "not_this_purchase" } : { outcome }) } };
}

/** A refund or a lost dispute whose PaymentIntent no row names yet: a Quick
 *  purchase's payment can be given back before its own event arrives. The
 *  settle step reads both from Stripe. */
async function quickCharge(deps: EventDeps, event: ConnectEvent, charge: Record<string, unknown>): Promise<EventAnswer | null> {
  const id = (charge.metadata as Record<string, unknown> | null | undefined)?.purchase_id;
  return isUuid(id) ? await quickEvent(deps, event, id) : null;
}

/** A voucher's PaymentIntent (MESITA-3552). A Checkout's own PI carries the
 *  same metadata: checkout.session.* owns those, so only a purchase with no
 *  session (bought with a saved card) is settled here. succeeded credits it
 *  (wallet_credit_purchase, replay-safe); canceled fails it; payment_failed
 *  is logged (the guest's own tap already released it, or the cron cancels
 *  it after ten minutes). A basket (MESITA-3841): the PI names the lead;
 *  every row (the lead and its followers) is credited or released. */
async function voucherIntent(
  admin: SupabaseClient,
  stripe: StripeCall,
  event: ConnectEvent,
  obj: Record<string, unknown>,
  meta: Record<string, unknown>,
  piId: string,
  tag: string,
): Promise<EventAnswer> {
  const store = purchaseStore(admin);
  let row = typeof meta.purchase_id === "string" && /^[0-9a-f-]{36}$/i.test(meta.purchase_id) ? await store.read(meta.purchase_id) : null;
  if (!row) {
    const byPi = await admin.from("wallet_purchases").select("id").eq("stripe_payment_intent_id", piId).is("basket_lead_id", null).maybeSingle();
    if (byPi.error) throw new Error(`purchases_read: ${byPi.error.message}`);
    if (byPi.data) row = await store.read((byPi.data as { id: string }).id);
  }
  if (!row) {
    console.log("[connect-events] voucher_pi_unknown", tag, piId);
    return ignored("unknown_purchase");
  }
  if (row.stripe_checkout_session_id || row.paid_by === QUICK) return { status: 200, body: { ok: true, purchase_id: row.id, ignored: "checkout_owns_it" } };
  if (event.type === "payment_intent.payment_failed") {
    const err = (obj.last_payment_error ?? {}) as Record<string, unknown>;
    console.log("[connect-events] voucher_pi_failed", tag, row.id, String(err.decline_code ?? err.code ?? ""));
    return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "payment_failed_logged" } };
  }
  const followers = await store.followers(row.id);
  const basket = followers.length > 0 ? { basket: followers.length + 1 } : {};
  if (event.type === "payment_intent.succeeded") {
    // MESITA-5888: the fee check of every settle path, before the credit.
    await correctFeeMark(store, { leadId: row.id, piId, rows: [row, ...followers], pi: { ...obj, status: "succeeded" } });
    const outcome = await store.credit(
      row.id,
      piId,
      availableAtFromSession(obj, event.created, undefined, "paid"),
      availableAtFromSession(obj, event.created, undefined, "bonus"),
    );
    for (const f of followers) {
      await store.credit(
        f.id,
        piId,
        availableAtFromSession(obj, event.created, f.voucher, "paid"),
        availableAtFromSession(obj, event.created, f.voucher, "bonus"),
      );
    }
    // MESITA-4384: an express purchase's wallet, by the one writer.
    if (row.pay_source === "express") await recordPayWith(store, stripe, { leadId: row.id, account: event.account as string, pi: obj });
    // MESITA-5603: Stripe's own fee on the charge, by the one writer.
    await recordStripeFee(stripeFeeStore(admin), stripe, { paymentIntent: piId, account: event.account as string });
    return { status: 200, body: { ok: true, purchase_id: row.id, outcome, ...basket } };
  }
  await store.release(row.id, "pi_canceled");
  for (const f of followers) await store.release(f.id, "pi_canceled");
  return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "released", ...basket } };
}

/** When one part of a voucher turns Available, from the charge, here the
 *  event's time (MESITA-5145: what was paid at once, the bonus 3 hours
 *  later). It reads the same rule as the read path (wallet.ts
 *  availableAtFor), so the two never disagree. */
function availableAtFromSession(session: Record<string, unknown>, createdSec: number | undefined, voucher: string | null | undefined, part: CreditPart): string | null {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  const key = voucher !== undefined ? voucher : (typeof meta.voucher === "string" ? meta.voucher : null);
  const base = (createdSec ?? Math.floor(Date.now() / 1000)) * 1000;
  return availableAtFor(key, base, part);
}
