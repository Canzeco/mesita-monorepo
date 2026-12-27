// A guest's payment as the live doors read it (MESITA-3304, W2a).
//
//   consumer-payment-get    readPayment → paymentView
//   service-proof-get         readProof   → proofView
//   service-proof-seen-mark   markProofSeen
//
// MESITA-5239: the guest-led start and outside payment doors are gone.
// No Stripe call here: a bill's card part (MESITA-6653, behind the place's
// pay_cards) is charged by bill-card.ts, which writes its row through
// markBillCardFeeAtCharge and attachBillCardIntent below.

import { FEE_AT_CHARGE } from "../wallet/fee.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { withVouchersUpTo } from "../business/payments-list-row.ts";
import { proofUrl } from "./proof.ts";
import { paymentRef } from "./tab.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";

// ── Reads ────────────────────────────────────────────────────────────────────

export type PaymentRow = {
  id: string;
  place_id: string;
  status: string;
  amount_cents: number;
  credit_cents: number;
  /** The card part and the tip (MESITA-3305); 0 on a credit-only payment. */
  card_cents: number;
  tip_cents: number;
  /** The part paid outside Mesita, confirmed by the waiter (MESITA-3545). */
  outside_cents?: number;
  currency: string;
  /** Null while a card part's Checkout is still open. */
  paid_at: string | null;
  proof_token: string | null;
  proof_seen_at: string | null;
  ticket: string | null;
  /** Card + tip refunded so far (Stripe's cumulative amount_refunded, capped). */
  refunded_cents: number;
  livemode: boolean;
  stripe_checkout_session_id: string | null;
  stripe_account_id: string | null;
  /** MESITA-8051: Stripe's id for the card part. */
  stripe_payment_intent_id?: string | null;
  created_at: string;
  expires_at: string | null;
};

const PAYMENT_COLUMNS =
  "id, place_id, status, amount_cents, credit_cents, card_cents, tip_cents, outside_cents, currency, paid_at, " +
  "proof_token, proof_seen_at, ticket, refunded_cents, livemode, stripe_checkout_session_id, stripe_account_id, stripe_payment_intent_id, created_at, expires_at";

/** The place's two marks beside its name (MESITA-3321): the Premier tier
 *  (red) and the Mesita Payments mark (green). */
type PlaceMarksView = { tier: number | null; mesita_pay: boolean };

/** What the guest's Pay page shows for one of their payments: the proof
 *  (once paid), the seen stamp, the status as it stands (a refund reads
 *  Refunded; an open card part reads open), the ticket the guest typed and
 *  how much was refunded (MESITA-3539). `marks` rides on the place when the
 *  caller read them. */
export function paymentView(row: PaymentRow, placeName: string | null, marks?: PlaceMarksView | null) {
  return {
    payment_id: row.id,
    place: { id: row.place_id, name: placeName, ...(marks ? { marks } : {}) },
    status: row.status,
    amount_cents: row.amount_cents,
    credit_cents: row.credit_cents,
    card_cents: row.card_cents,
    tip_cents: row.tip_cents,
    outside_cents: row.outside_cents ?? 0,
    currency: row.currency,
    paid_at: row.paid_at,
    expires_at: row.expires_at ?? null,
    proof_seen_at: row.proof_seen_at,
    proof: row.proof_token && row.paid_at ? { token: row.proof_token, url: proofUrl(row.proof_token) } : null,
    ticket: row.ticket,
    refunded_cents: row.refunded_cents ?? 0,
    // MESITA-8051: Stripe's reference of the card part, once paid.
    payment_ref: paymentRef(row),
    test_mode: !row.livemode,
  };
}

/** The place's marks for the proof: its Premier tier (profiles.boost_tier,
 *  read with the name, as the Pay list reads it) and moneyState's Mesita Payments
 *  mark. A failed switch read answers no green mark; the proof still shows. */
export async function readPlaceMarks(admin: SupabaseClient, placeId: string, tier: number | null): Promise<PlaceMarksView> {
  try {
    const money = await withVouchersUpTo(admin, [{ id: placeId }]);
    return { tier, mesita_pay: money[0]?.mesita_pay ?? false };
  } catch (err) {
    console.error("[pay] marks_read_failed", JSON.stringify({ place_id: placeId, error: String(err) }));
    return { tier, mesita_pay: false };
  }
}

/** The guest's own payment in any state, or null when it is not theirs:
 *  the door answers 404 gone. An open card part is read so the Pay page
 *  can settle it or resume its Checkout (MESITA-3305). */
export async function readPayment(
  admin: SupabaseClient,
  consumerId: string,
  paymentId: string,
): Promise<{ ok: true; row: PaymentRow | null; placeName: string | null; placeTier?: number | null } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("wallet_payments")
    .select(PAYMENT_COLUMNS)
    .eq("id", paymentId)
    .eq("consumer_id", consumerId)
    .maybeSingle();
  if (error) return { ok: false, error: `payment: ${error.message}` };
  const row = (data as PaymentRow | null) ?? null;
  if (!row) return { ok: true, row: null, placeName: null };
  const place = await readVoucherPlace(admin, row.place_id);
  if (!place.ok) return { ok: false, error: place.error };
  return { ok: true, row, placeName: place.place?.name ?? null, placeTier: place.place?.boost_tier ?? null };
}

/** The staff page's read: what Mesita received, nothing about who paid. */
export function proofView(row: PaymentRow, placeName: string | null, nowIso: string) {
  return {
    place: { name: placeName },
    amount_cents: row.amount_cents,
    currency: row.currency,
    paid_at: row.paid_at,
    status: row.status,
    seen_at: row.proof_seen_at,
    server_time: nowIso,
    test_mode: !row.livemode,
    ticket: row.ticket,
  };
}

/** The paid payment a proof token names, or null (unknown, or a W2b row not
 *  paid yet). */
export async function readProof(
  admin: SupabaseClient,
  token: string,
): Promise<{ ok: true; row: PaymentRow | null; placeName: string | null } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("wallet_payments")
    .select(PAYMENT_COLUMNS)
    .eq("proof_token", token)
    .not("paid_at", "is", null)
    .maybeSingle();
  if (error) return { ok: false, error: `proof: ${error.message}` };
  const row = (data as PaymentRow | null) ?? null;
  if (!row) return { ok: true, row: null, placeName: null };
  const place = await readVoucherPlace(admin, row.place_id);
  if (!place.ok) return { ok: false, error: place.error };
  return { ok: true, row, placeName: place.place?.name ?? null };
}

/** Stamps the proof seen once and answers the stamp, whether this tap or an
 *  earlier one set it; `already` is true when an earlier tap set it (a second
 *  waiter's tap, MESITA-6144); null when no paid payment carries the token. The
 *  update only ever moves the stamp from null to a time, so reading it back
 *  after a no-op update is stable. */
export async function markProofSeen(
  admin: SupabaseClient,
  token: string,
  nowIso: string,
): Promise<{ ok: true; seenAt: string | null; paymentId: string | null; already: boolean } | { ok: false; error: string }> {
  const { data: stamped, error: updErr } = await admin
    .from("wallet_payments")
    .update({ proof_seen_at: nowIso })
    .eq("proof_token", token)
    .is("proof_seen_at", null)
    .not("paid_at", "is", null)
    .select("id, proof_seen_at");
  if (updErr) return { ok: false, error: `seen: ${updErr.message}` };
  const first = (stamped as Array<{ id: string; proof_seen_at: string }> | null)?.[0];
  if (first) return { ok: true, seenAt: first.proof_seen_at, paymentId: first.id, already: false };

  const { data, error } = await admin
    .from("wallet_payments")
    .select("id, proof_seen_at")
    .eq("proof_token", token)
    .not("paid_at", "is", null)
    .maybeSingle();
  if (error) return { ok: false, error: `seen_read: ${error.message}` };
  const row = data as { id: string; proof_seen_at: string | null } | null;
  return { ok: true, seenAt: row?.proof_seen_at ?? null, paymentId: row?.id ?? null, already: true };
}

/** Admin › Money issues "Retry settle": needs_review → open with its tries
 *  reset, only while never paid. */
export async function reopenPaymentForRetry(admin: SupabaseClient, id: string) {
  return await admin.from("wallet_payments")
    .update({ status: "open", settle_tries: 0, stripe_error: null })
    .eq("id", id).eq("status", "needs_review").is("paid_at", null)
    .select("id").maybeSingle();
}

/** A released card hold was cancelled at Stripe: stamp it once, so the cron
 *  never asks again. */
export async function markHoldCancelled(admin: SupabaseClient, id: string, nowIso: string) {
  return await admin.from("wallet_payments")
    .update({ hold_cancelled_at: nowIso, updated_at: nowIso })
    .eq("id", id).is("hold_cancelled_at", null);
}

/** MESITA-6656: Stripe's own fee on a card bill's charge, as Stripe reported
 *  it (wallet/stripe-fee.ts billStripeFeeStore). Written once: a row that
 *  already holds one is left alone. */
export async function setPaymentStripeFee(
  admin: SupabaseClient,
  id: string,
  fee: { cents: number; currency: string; payer: "account" | "application" },
) {
  return await admin.from("wallet_payments")
    .update({ stripe_fee_cents: fee.cents, stripe_fee_currency: fee.currency, stripe_fee_payer: fee.payer })
    .eq("id", id).is("stripe_fee_cents", null);
}

/** MESITA-6798: the card Stripe charged. Written once, beside the fee. */
export async function setPaymentCard(admin: SupabaseClient, id: string, card: { brand: string; last4: string }) {
  return await admin.from("wallet_payments").update({ card_brand: card.brand, card_last4: card.last4 }).eq("id", id).is("card_last4", null);
}

/** MESITA-6768: the card bill's charge about to be created carries Mesita's
 *  fee (fee.ts): fee_collected = FEE_AT_CHARGE on the card row, only while it
 *  is open and names no PaymentIntent, the twin of purchases.ts
 *  markPurchaseFeeAtCharge. The stored amount (application_fee_cents, 5% of
 *  the card part, never the tip) is not touched. */
export async function markBillCardFeeAtCharge(admin: SupabaseClient, id: string) {
  return await admin.from("wallet_payments")
    .update({ fee_collected: FEE_AT_CHARGE })
    .eq("id", id).eq("part", "card").in("status", ["opening", "open"]).is("stripe_payment_intent_id", null)
    .select("id");
}

/** MESITA-6653: names a card bill's PaymentIntent on its open card row, once
 *  (only while it names none), so only a row that names a PaymentIntent can
 *  be paid by it. The caller reads the row back to know it took. */
export async function attachBillCardIntent(admin: SupabaseClient, id: string, pi: string) {
  return await admin.from("wallet_payments")
    .update({ stripe_payment_intent_id: pi })
    .eq("id", id).eq("part", "card").in("status", ["opening", "open"]).is("stripe_payment_intent_id", null);
}
