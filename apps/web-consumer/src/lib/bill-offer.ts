// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145): the pure half of the
// Payment view's one optional box. No React, no network: the words, the error
// lines, the Pay button's label, once-per-bill and the processing lock, so the
// tests read them bare. The pick, its one retry and the buy's UUIDv5 request id
// are the shared rule (supabase/supabase/functions/_shared/bills/bill-offer.ts,
// copied into the package by sync-shared); the phone's twin of this module is
// apps/mobile-consumer/src/features/pay/bill-offer.ts.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { BONUS_WAIT_SEC_DEFAULT } from "@mesita/place-profile/lib/offers";
import { say } from "@/i18n/say";
import type { BillOffer } from "@mesita/place-profile";

export { billOfferRequestId, pickBillOffer, retryBillOffer, type BillOffer, type BillOfferKey } from "@mesita/place-profile";

/** The bill before tip minus the credit the quote already applies. */
export function billLeftCents(bill: { bill_cents: number | null; quote: { credit_cents: number } | null }): number {
  return Math.max(0, (bill.bill_cents ?? 0) - (bill.quote?.credit_cents ?? 0));
}

/** "The bonus lands in 3 hours.": bonusWaitWords' rule, in the guest's language. */
function bonusWhenLine(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(sec ?? BONUS_WAIT_SEC_DEFAULT));
  if (s === 0) return say("pay.offer.bonusNow");
  if (s % 3600 === 0) return say("pay.offer.bonusHours", { count: s / 3600 });
  return say("pay.offer.bonusMinutes", { count: Math.round(s / 60) });
}

/** The box's three rows, its button and its bought row (Design decisions).
 *  The rows read in the guest's language (pay.offer.*, MESITA-5821); the
 *  button stays English. */
export function billOfferWords(offer: BillOffer, currency: string, place: string) {
  const price = moneyLabel(offer.price_cents, currency);
  const part = moneyLabel(offer.to_bill_cents, currency);
  return {
    heading: say("pay.offer.heading", { price }),
    pays: say("pay.offer.pays", { amount: part }),
    stays: say("pay.offer.stays", { left: moneyLabel(offer.left_cents, currency), bonus: moneyLabel(offer.bonus_cents, currency), place }),
    bonusWhen: bonusWhenLine(offer.bonus_after_sec),
    button: `Buy Credits ${price}`,
  };
}

/** "✓ Credits bought · MX$500 applied to this bill". */
export function boughtWords(partCents: number, currency: string): string {
  return say("pay.offer.bought", { amount: moneyLabel(partCents, currency) });
}

export type BillOfferError = "place_cap" | "welcome_first" | "price_changed" | "declined" | "expired" | "credited" | "bill_expired" | "daily_limit";

/** The one-line reasons, verbatim from the plan's Design decisions. */
export function billOfferErrorLine(error: BillOfferError, newPrice?: string | null): string {
  switch (error) {
    case "place_cap":
      return say("pay.offer.placeCap");
    case "welcome_first":
      return say("pay.offer.welcomeFirst");
    case "price_changed":
      return newPrice ? say("pay.offer.priceChangedTo", { price: newPrice }) : say("pay.offer.priceChanged");
    case "declined":
      return say("pay.offer.declined");
    case "expired":
      return say("pay.offer.expired");
    case "credited":
      return say("pay.offer.credited");
    case "bill_expired":
      return say("pay.offer.billExpired");
    // MESITA-5760: the guest's credit purchases reached the limit (the box
    // says when it opens again from retry_at, MESITA-5896).
    case "daily_limit":
      return say("pay.offer.dailyLimit");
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

/** The Payment view's one filled button while the box matters: "Your credit
 *  purchase is processing" (card pay locked), then after the purchase
 *  "Confirm" when nothing is left, else "Pay {what is left, the tip at least}". Null: the screen keeps its
 *  own label. */
export function payLabel(state: { processing: boolean; bought: boolean; owedCents: number; currency: string }): string | null {
  if (state.processing) return "Your credit purchase is processing";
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
