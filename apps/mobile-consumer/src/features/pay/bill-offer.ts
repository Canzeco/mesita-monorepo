// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145): the pure half of the
// Payment step's one optional box. No React, no network: the words, the pick,
// the buy's request id and the box's states, so the tests read them bare.

import { moneyLabel } from "@/generated/shared/lib/money";
import { bonusWaitWords } from "@/generated/shared/lib/offers";
import type { BillOffer } from "@/generated/shared/bill-offer";

// The pick, its one retry and the buy's UUIDv5 request id are the shared rule
// (supabase/supabase/functions/_shared/bills/bill-offer.ts, copied by sync-shared).
export { billOfferRequestId, pickBillOffer, retryBillOffer, type BillOffer, type BillOfferKey } from "@/generated/shared/bill-offer";

/** The bill before tip minus the credit the quote already applies. */
export function billLeftCents(bill: { billCents: number | null; quote: { creditCents: number } | null }): number {
  return Math.max(0, (bill.billCents ?? 0) - (bill.quote?.creditCents ?? 0));
}

/** The box's three rows and its button, every amount through moneyLabel. */
export function billOfferWords(offer: BillOffer, currency: string, place: string) {
  const part = offer.to_bill_cents;
  const price = moneyLabel(offer.price_cents, currency);
  return {
    heading: `Prepay ${price} here and pay this bill with it`,
    pays: `${moneyLabel(part, currency)} pays this bill`,
    stays: `${moneyLabel(offer.left_cents, currency)} + ${moneyLabel(offer.bonus_cents, currency)} bonus stays at ${place} for your next visit`,
    bonusWhen: `The bonus lands ${bonusWaitWords(offer.bonus_after_sec)}.`,
    button: `Prepay ${price}`,
    bought: `✓ Prepay bought · ${moneyLabel(part, currency)} applied to this bill`,
  };
}

export type BillOfferError =
  | "place_cap"
  | "welcome_first"
  | "price_changed"
  | "declined"
  | "expired"
  | "credited"
  | "bill_expired"
  | "daily_limit";

/** The one-line reasons (Design decisions). */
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
    // MESITA-5760: the guest's voucher purchases today reached the limit.
    case "daily_limit":
      return "You've reached the purchase limit for now. Try again later.";
  }
}

/** The buy door's refusals and the status door's ends, as the box's errors. */
export function errorOfCode(code: string): BillOfferError {
  if (code === "place_cap" || code === "welcome_first" || code === "price_changed" || code === "daily_limit") return code;
  if (code === "expired") return "expired";
  return "declined";
}

/** The device clock, read only in handlers and timers. */
export function clockNow(): number {
  return Date.now();
}

/** "Pay by card instead" wakes 60 seconds into a purchase. */
export const CARD_INSTEAD_AFTER_MS = 60_000;
/** The purchase's status is read this often while it processes. */
export const POLL_MS = 5_000;

/** The Payment step's one filled button: "Your Prepay is processing" while a
 *  Prepay runs (card pay locked), "Confirm" when nothing is left, "Pay {x}"
 *  after a Prepay paid the bill (the tip, or what is left). Else null: the
 *  screen keeps its own label. */
export function payLabel(state: { processing: boolean; bought: boolean; owedCents: number; currency: string }): string | null {
  if (state.processing) return "Your Prepay is processing";
  if (!state.bought) return null;
  return state.owedCents === 0 ? "Confirm" : `Pay ${moneyLabel(state.owedCents, state.currency)}`;
}

// ── Once per bill, and the guest-and-place processing lock ───────────────────

const shownBills = new Set<string>();

/** True the first time a bill's box shows on this device: `pay_bill_offer_shown`
 *  is sent once per bill id, never again on a re-render or re-quote. */
export function firstShow(billId: string): boolean {
  if (shownBills.has(billId)) return false;
  shownBills.add(billId);
  return true;
}

export type OpenPrepay = { purchaseId: string; startedAt: number; voucher: string; partCents: number };
const openByPlace = new Map<string, OpenPrepay>();

/** The processing lock is the guest's and the place's, not the bill's: a resent
 *  bill with a new id still sees the Prepay that is running. */
export const openPrepays = {
  get: (placeId: string): OpenPrepay | null => openByPlace.get(placeId) ?? null,
  set: (placeId: string, open: OpenPrepay) => void openByPlace.set(placeId, open),
  clear: (placeId: string) => void openByPlace.delete(placeId),
};
