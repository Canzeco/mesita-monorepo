// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145): the pure half of the
// Payment view's one optional box. No React, no network: the words, the error
// lines, the Pay button's label, once-per-bill and the processing lock, so the
// tests read them bare. The pick, its one retry and the buy's UUIDv5 request id
// are the shared rule (supabase/supabase/functions/_shared/bills/bill-offer.ts,
// copied into the package by sync-shared); the phone's twin of this module is
// apps/mobile-consumer/src/features/pay/bill-offer.ts.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { bonusWaitWords } from "@mesita/place-profile/lib/offers";
import type { BillOffer } from "@mesita/place-profile";

export { billOfferRequestId, pickBillOffer, retryBillOffer, type BillOffer, type BillOfferKey } from "@mesita/place-profile";

/** The bill before tip minus the credit the quote already applies. */
export function billLeftCents(bill: { bill_cents: number | null; quote: { credit_cents: number } | null }): number {
  return Math.max(0, (bill.bill_cents ?? 0) - (bill.quote?.credit_cents ?? 0));
}

/** The box's three rows, its button and its bought row (Design decisions). */
export function billOfferWords(offer: BillOffer, currency: string, place: string) {
  const price = moneyLabel(offer.price_cents, currency);
  const part = moneyLabel(offer.to_bill_cents, currency);
  return {
    heading: `Prepay ${price} here and pay this bill with it`,
    pays: `${part} pays this bill`,
    stays: `${moneyLabel(offer.left_cents, currency)} + ${moneyLabel(offer.bonus_cents, currency)} bonus stays at ${place} for your next visit`,
    bonusWhen: `The bonus lands ${bonusWaitWords(offer.bonus_after_sec)}.`,
    button: `Prepay ${price}`,
  };
}

/** "✓ Prepay bought · MX$500 applied to this bill". */
export function boughtWords(partCents: number, currency: string): string {
  return `✓ Prepay bought · ${moneyLabel(partCents, currency)} applied to this bill`;
}

export type BillOfferError = "place_cap" | "welcome_first" | "price_changed" | "declined" | "expired" | "credited" | "bill_expired" | "daily_limit";

/** The one-line reasons, verbatim from the plan's Design decisions. */
export function billOfferErrorLine(error: BillOfferError, newPrice?: string | null): string {
  switch (error) {
    case "place_cap":
      return "This place's Prepay limit is reached.";
    case "welcome_first":
      return "Buy Welcome first.";
    case "price_changed":
      return newPrice ? `The price changed: ${newPrice}.` : "The price changed.";
    case "declined":
      return "Your card was declined. Pay this bill by card.";
    case "expired":
      return "We couldn't confirm your Prepay. Pay by card; if it lands, it stays as credits.";
    case "credited":
      return "Your Prepay went through; credits applied.";
    case "bill_expired":
      return "This bill expired; your waiter will resend it. Your Prepay is safe.";
    // MESITA-5760: the guest's voucher purchases reached the limit (the box
    // says when it opens again from retry_at, MESITA-5896).
    case "daily_limit":
      return "You've reached the purchase limit for now. Try again later.";
  }
}

/** The buy door's refusals and the status door's ends, as the box's errors. */
export function errorOfCode(code: string | null | undefined): BillOfferError {
  if (code === "place_cap" || code === "welcome_first" || code === "price_changed" || code === "expired" || code === "daily_limit") return code;
  return "declined";
}

/** A `price_changed` refusal's new price, when the body names one. */
export function newPriceOf(body: Record<string, unknown> | null | undefined): number | null {
  if (!body) return null;
  if (typeof body.price_cents === "number") return body.price_cents;
  const lines = body.lines;
  if (Array.isArray(lines) && lines[0] && typeof (lines[0] as { price_cents?: unknown }).price_cents === "number") {
    return (lines[0] as { price_cents: number }).price_cents;
  }
  return null;
}

/** "Pay by card instead" wakes 60 seconds into a purchase. */
export const CARD_INSTEAD_AFTER_MS = 60_000;
/** The purchase's status is read this often while it processes, ONLY when
 *  the guest's Realtime channel is not joined (the flag off, the socket
 *  away). Joined, the screen waits for the `purchase` event and reads once
 *  (MESITA-5803). The money guard pins this number to BILL_POLL_SECONDS
 *  (config-section-money.test.ts, MESITA-5614), so it does not move here. */
export const POLL_MS = 5_000;
/** While the channel IS joined, the purchase is still read this often
 *  (MESITA-5891): joined is not proof that events arrive (the database drops
 *  an event when realtime.messages has no partition for today), and a guest
 *  waiting on a Prepay must never wait forever. */
export const LIVE_SAFETY_POLL_MS = 15_000;

/** The Payment view's one filled button while the box matters: "Your Prepay is
 *  processing" (card pay locked), then after a Prepay "Confirm" when nothing is
 *  left, else "Pay {what is left, the tip at least}". Null: the screen keeps its
 *  own label. */
export function payLabel(state: { processing: boolean; bought: boolean; owedCents: number; currency: string }): string | null {
  if (state.processing) return "Your Prepay is processing";
  if (!state.bought) return null;
  return state.owedCents === 0 ? "Confirm" : `Pay ${moneyLabel(state.owedCents, state.currency)}`;
}

// ── Once per bill, and the guest-and-place processing lock ───────────────────

const shownBills = new Set<string>();

/** True the first time a bill's box shows in this tab: `pay_bill_offer_shown`
 *  goes once per bill id, never again on a re-render or re-quote. */
export function firstShow(billId: string): boolean {
  if (shownBills.has(billId)) return false;
  shownBills.add(billId);
  return true;
}

export type OpenPrepay = { purchaseId: string; startedAt: number; voucher: string; partCents: number };

const LOCK_KEY = "mesita.pay.billPrepay.";
const openByPlace = new Map<string, OpenPrepay>();

function stored(placeId: string): OpenPrepay | null {
  try {
    const raw = window.sessionStorage.getItem(LOCK_KEY + placeId);
    const v = raw ? (JSON.parse(raw) as OpenPrepay) : null;
    return v && typeof v.purchaseId === "string" ? v : null;
  } catch {
    return null;
  }
}

/** The processing lock is the guest's and the place's, never the bill's: a
 *  resent bill with a new id still sees the Prepay that is running. Kept in
 *  this tab's session too, so a reload keeps card pay locked. */
export const openPrepays = {
  get(placeId: string): OpenPrepay | null {
    return openByPlace.get(placeId) ?? stored(placeId);
  },
  set(placeId: string, open: OpenPrepay): void {
    openByPlace.set(placeId, open);
    try {
      window.sessionStorage.setItem(LOCK_KEY + placeId, JSON.stringify(open));
    } catch {
      // Private mode: the in-memory lock still holds.
    }
  },
  clear(placeId: string): void {
    openByPlace.delete(placeId);
    try {
      window.sessionStorage.removeItem(LOCK_KEY + placeId);
    } catch {
      // Nothing was kept.
    }
  },
};
