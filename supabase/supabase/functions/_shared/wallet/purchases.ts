// The writer of wallet_purchases: every insert, update, upsert or delete on
// the voucher purchase ledger goes through a function here. Callers keep their
// own error handling; each function runs the query chain and answers what
// PostgREST answered ({ data, error }). Reads may live elsewhere.
//
// Its imports are the client type and fee.ts's word for a charge that
// carries the fee (MESITA-5610; fee.ts imports money.ts and types only), so
// every wallet, bills and admin module can call it without an import cycle.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { FEE_AT_CHARGE, NO_FEE_AT_CHARGE } from "./fee.ts";

/** opening/open → expired. A voucher purchase settles only through a
 *  PaymentIntent and opens no Checkout (MESITA-7962), so the two callers
 *  close leftovers: a row naming neither a session nor a PaymentIntent, past
 *  the Checkout window (wallet.ts settlePurchase), and a row whose session
 *  Stripe reports expired (connect-event-dispatch.ts). */
export async function expireOpenPurchase(admin: SupabaseClient, id: string) {
  return await admin
    .from("wallet_purchases")
    .update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["opening", "open"]);
}

/** opening → failed with no_session: the row's start never finished, so it
 *  never named its PaymentIntent (settle-cron.ts, an `opening` row older
 *  than 10 minutes). The code keeps its name from the Checkout days. */
export async function failStaleOpeningPurchase(admin: SupabaseClient, id: string, updatedAt: string) {
  return await admin
    .from("wallet_purchases")
    .update({ status: "failed", stripe_error: "no_session", updated_at: updatedAt })
    .eq("id", id)
    .eq("status", "opening");
}

/** A Stripe dispute's status on these voucher purchases. */
export async function flagPurchaseDispute(admin: SupabaseClient, ids: string[], status: string, disputedAt: string) {
  return await admin.from("wallet_purchases").update({ dispute_status: status, disputed_at: disputedAt }).in("id", ids);
}

/** MESITA-8110: opening → open naming a Quick Checkout purchase's Checkout
 *  session; only while no session and no PaymentIntent are stored. The
 *  visitor gets Stripe's address only after this wrote its row. */
export async function openPurchaseSession(admin: SupabaseClient, id: string, sessionId: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "open", stripe_checkout_session_id: sessionId, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "opening")
    .is("stripe_payment_intent_id", null).is("stripe_checkout_session_id", null)
    .select("id");
}

/** MESITA-8110: opening → failed when Stripe refused to make the Checkout.
 *  Only while the row names no session, so a twin request that opened one
 *  keeps it. */
export async function failOpeningPurchase(admin: SupabaseClient, id: string, stripeError: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "failed", stripe_error: stripeError, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "opening")
    .is("stripe_payment_intent_id", null).is("stripe_checkout_session_id", null);
}

/** MESITA-8110: failUnpaidReviewPurchase's twin for a Quick Checkout
 *  purchase, matched on its session: needs_review → failed once Stripe says
 *  the session expired unpaid. */
export async function failUnpaidReviewSession(admin: SupabaseClient, id: string, sessionId: string, stripeError: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "failed", stripe_error: stripeError, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "needs_review").is("paid_at", null).eq("uncovered_cents", 0)
    .eq("stripe_checkout_session_id", sessionId)
    .select("id");
}

/** opening → open naming the PaymentIntent, on the row and every basket
 *  follower of it in one statement; only while no PI and no session are
 *  stored. */
export async function openPurchasePi(admin: SupabaseClient, id: string, pi: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "open", stripe_payment_intent_id: pi, updated_at: new Date().toISOString() })
    .or(`id.eq.${id},basket_lead_id.eq.${id}`).eq("status", "opening")
    .is("stripe_payment_intent_id", null).is("stripe_checkout_session_id", null)
    .select("id");
}

/** MESITA-5548: the charge about to be created carries Mesita's fee
 *  (fee.ts): fee_collected = FEE_AT_CHARGE on the row and every basket
 *  follower of it, only while none of them names a PaymentIntent. The stored
 *  amount (application_fee_cents) is not touched. Against Postgres, and
 *  against a PaymentIntent being named at the same moment, this statement is
 *  pgTAP's (wallet_fee_at_charge.test.sql and its _concurrent twin); that it
 *  is this statement is fee.test.ts's. */
export async function markPurchaseFeeAtCharge(admin: SupabaseClient, id: string) {
  return await admin.from("wallet_purchases")
    .update({ fee_collected: FEE_AT_CHARGE, updated_at: new Date().toISOString() })
    .or(`id.eq.${id},basket_lead_id.eq.${id}`).eq("status", "opening")
    .is("stripe_payment_intent_id", null)
    .select("id");
}

/** MESITA-5838: the charge the rows name already took money (or is taking
 *  it) WITHOUT Mesita's fee, over rows marked FEE_AT_CHARGE: the mark is
 *  corrected to what the charge took (NO_FEE_AT_CHARGE), on the row and every
 *  basket follower of it, only on rows that name this PaymentIntent and still
 *  carry the mark. The stored amount (application_fee_cents) is not touched. */
export async function markPurchaseFeeNotTaken(admin: SupabaseClient, id: string, pi: string) {
  return await admin.from("wallet_purchases")
    .update({ fee_collected: NO_FEE_AT_CHARGE, updated_at: new Date().toISOString() })
    .or(`id.eq.${id},basket_lead_id.eq.${id}`).eq("stripe_payment_intent_id", pi)
    .eq("fee_collected", FEE_AT_CHARGE)
    .select("id");
}

/** opening/open → failed with the Stripe code; a paid row is left alone.
 *
 *  A row that names a PaymentIntent is failed only by a caller that cancelled
 *  it first, or read it cancelled (MESITA-6590). A caller that fails a row
 *  BEFORE any charge (a card that is gone, a charge Stripe refused to create)
 *  passes `onlyUncharged`: the update then also requires that no PaymentIntent
 *  is named, so a twin press that named and confirmed one in the meantime
 *  keeps its row for the settle paths. */
export async function releasePurchase(admin: SupabaseClient, id: string, stripeError: string, opts?: { onlyUncharged?: boolean }) {
  const q = admin.from("wallet_purchases")
    .update({ status: "failed", stripe_error: stripeError, updated_at: new Date().toISOString() })
    .eq("id", id).in("status", ["opening", "open"]);
  return opts?.onlyUncharged ? await q.is("stripe_payment_intent_id", null) : await q;
}

/** MESITA-6776: needs_review → failed with the Stripe code, for a purchase the
 *  settle gave up on that was never paid, whose PaymentIntent Stripe now
 *  reports cancelled (nothing was charged). Only while it is still unpaid,
 *  owes nothing uncovered and names this PaymentIntent, so a credit or a
 *  staff retry landing first keeps its row. A late success can still move it
 *  to paid (the one door out of failed, ticket_final_status). */
export async function failUnpaidReviewPurchase(admin: SupabaseClient, id: string, pi: string, stripeError: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "failed", stripe_error: stripeError, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "needs_review").is("paid_at", null).eq("uncovered_cents", 0)
    .eq("stripe_payment_intent_id", pi)
    .select("id");
}

/** The wallet that paid an express purchase, on the row and every follower. */
export async function setPurchasePayWith(admin: SupabaseClient, id: string, wallet: "apple_pay" | "google_pay") {
  return await admin.from("wallet_purchases")
    .update({ pay_with: wallet, updated_at: new Date().toISOString() })
    .or(`id.eq.${id},basket_lead_id.eq.${id}`).eq("pay_source", "express");
}

/** MESITA-5603: Stripe's own fee on the row's charge, as Stripe reported it
 *  (stripe-fee.ts). Written once: a row that already holds one is left alone. */
export async function setPurchaseStripeFee(
  admin: SupabaseClient,
  id: string,
  fee: { cents: number; currency: string; payer: "account" | "application" },
) {
  return await admin.from("wallet_purchases")
    .update({ stripe_fee_cents: fee.cents, stripe_fee_currency: fee.currency, stripe_fee_payer: fee.payer })
    .eq("id", id).is("stripe_fee_cents", null);
}

/** MESITA-6798: the card Stripe charged. Written once, beside the fee. */
export async function setPurchaseCard(admin: SupabaseClient, id: string, card: { brand: string; last4: string }) {
  return await admin.from("wallet_purchases").update({ card_brand: card.brand, card_last4: card.last4 }).eq("id", id).is("card_last4", null);
}

/** Admin › Money issues "Retry settle": needs_review → open with its tries
 *  reset, only while never paid. */
export async function reopenPurchaseForRetry(admin: SupabaseClient, id: string) {
  return await admin.from("wallet_purchases")
    .update({ status: "open", settle_tries: 0, stripe_error: null })
    .eq("id", id).eq("status", "needs_review").is("paid_at", null)
    .select("id").maybeSingle();
}
