// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145): the pure half of the
// Payment step's one optional box. No React, no network: the words, the pick,
// the buy's request id and the box's states, so the tests read them bare.

import { moneyLabel } from "@/generated/shared/lib/money";
import { BONUS_WAIT_SEC_DEFAULT } from "@/generated/shared/lib/offers";
import type { BillOffer } from "@/generated/shared/bill-offer";
import i18n from "@/lib/i18n/config";

// The pick, its one retry and the buy's UUIDv5 request id are the shared rule
// (supabase/supabase/functions/_shared/bills/bill-offer.ts, copied by sync-shared).
export { billOfferRequestId, pickBillOffer, retryBillOffer, type BillOffer, type BillOfferKey } from "@/generated/shared/bill-offer";

/** The bill before tip minus the credit the quote already applies. */
export function billLeftCents(bill: { billCents: number | null; quote: { creditCents: number } | null }): number {
  return Math.max(0, (bill.billCents ?? 0) - (bill.quote?.creditCents ?? 0));
}

/** The bonus wait as the web's pay.offer.bonus* lines, the shared rule's
 *  bonusWaitWords cut (now, whole hours, else minutes). */
function bonusWhen(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(sec ?? BONUS_WAIT_SEC_DEFAULT));
  if (s === 0) return i18n.t("pay.offer.bonusNow");
  if (s % 3600 === 0) return i18n.t("pay.offer.bonusHours", { count: s / 3600 });
  return i18n.t("pay.offer.bonusMinutes", { count: Math.round(s / 60) });
}

/** The box's three rows and its button, every amount through moneyLabel. */
export function billOfferWords(offer: BillOffer, currency: string, place: string) {
  const part = offer.to_bill_cents;
  const price = moneyLabel(offer.price_cents, currency);
  return {
    heading: i18n.t("pay.offer.heading", { price }),
    pays: i18n.t("pay.offer.pays", { amount: moneyLabel(part, currency) }),
    stays: i18n.t("pay.offer.stays", { left: moneyLabel(offer.left_cents, currency), bonus: moneyLabel(offer.bonus_cents, currency), place }),
    bonusWhen: bonusWhen(offer.bonus_after_sec),
    button: i18n.t("pay.offer.button", { price }),
    bought: i18n.t("pay.offer.bought", { amount: moneyLabel(part, currency) }),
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
      return i18n.t("pay.offer.placeCap");
    case "welcome_first":
      return i18n.t("pay.offer.welcomeFirst");
    case "price_changed":
      return newPrice ? i18n.t("pay.offer.priceChangedTo", { price: newPrice }) : i18n.t("pay.offer.priceChanged");
    case "declined":
      return i18n.t("pay.offer.declined");
    case "expired":
      return i18n.t("pay.offer.expired");
    case "credited":
      return i18n.t("pay.offer.credited");
    case "bill_expired":
      return i18n.t("pay.offer.billExpired");
    // MESITA-5760: the guest's voucher purchases today reached the limit.
    case "daily_limit":
      return i18n.t("pay.offer.dailyLimit");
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

/** The Payment step's one filled button: "Your credit purchase is processing"
 *  while a Prepay runs (card pay locked), "Confirm" when nothing is left, "Pay {x}"
 *  after a Prepay paid the bill (the tip, or what is left). Else null: the
 *  screen keeps its own label. */
export function payLabel(state: { processing: boolean; bought: boolean; owedCents: number; currency: string }): string | null {
  if (state.processing) return i18n.t("pay.offer.processing");
  if (!state.bought) return null;
  return state.owedCents === 0 ? "Confirm" : i18n.t("pay.offer.payAmount", { amount: moneyLabel(state.owedCents, state.currency) });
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
