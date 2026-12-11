// PAY BILL BY CARD on the Payment step (MESITA-6656; the backend is
// MESITA-6653's, dormant behind the place's Mesita Payments switch).
//
// The bill poll says `card_pay` when the place takes it now. The guest's
// default card (payCard, method.ts's rule) pays what is left after their
// credit: the rest of the bill and the tip, `quote.outsideCents`, one direct
// charge on the place's Stripe account with no Mesita fee. Stripe's minimum
// (MX$10, 50 hundredths elsewhere) is the server's too: below it the card is
// not offered and the guest pays at the table.
//
// After the Pay: succeeded → the poll reads paid and opens the receipt;
// requires_action → the bank's check (runBankCheck, Stripe's SDK on the
// place's account), then the poll; processing → the poll. A refusal says
// its line; card_off and no_account hide the card for that bill.

import type { GuestBill } from "./visit";

/** Stripe's smallest charge, in hundredths: the server's BILL_CARD_MIN_CENTS. */
export function billCardMinCents(currency: string): number {
  return currency.toLowerCase() === "mxn" ? 1000 : 50;
}

/** What the card would be charged on this bill (the bill's rest plus the
 *  tip, after credit), or null when the card is not offered: the place does
 *  not take it, no quote, nothing to charge, or under Stripe's minimum. */
export function billCardCharge(bill: Pick<GuestBill, "cardPay" | "quote" | "currency"> | null): number | null {
  if (!bill || !bill.cardPay || !bill.quote) return null;
  const charge = bill.quote.outsideCents;
  if (!Number.isInteger(charge) || charge <= 0 || charge < billCardMinCents(bill.currency)) return null;
  return charge;
}

/** After the card Pay answered: the bank's check first, or straight to the poll. */
export function billCardNext(answer: { card: { status: string; client_secret?: string | null } | null }): "bank_check" | "poll" {
  return answer.card?.status === "requires_action" && !!answer.card.client_secret ? "bank_check" : "poll";
}

/** Refusals after which this bill offers no card (the place stopped taking it). */
export function billCardGone(code: string | null): boolean {
  return code === "card_off" || code === "no_account";
}

/** The guest's line for a refused card Pay, an i18n key under pay.billCard;
 *  null: the server's own sentence. */
export function billCardRefusalKey(code: string | null): string | null {
  switch (code) {
    case "card_declined":
      return "pay.billCard.declined";
    case "card_needs_auth":
      return "pay.billCard.needsAuth";
    case "card_off":
    case "no_account":
      return "pay.billCard.off";
    case "card_minimum":
      return "pay.billCard.minimum";
    case "in_progress":
      return "pay.billCard.inProgress";
    default:
      return null;
  }
}
