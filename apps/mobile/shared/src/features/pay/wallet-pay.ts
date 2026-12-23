import { isZeroDecimalCurrency } from "@/generated/shared/lib/money";

import type { ExpressSetup, ExpressStep, Wallet } from "./voucher-api";

// APPLE PAY AND GOOGLE PAY ON THE BUY SCREEN (MESITA-5842, the phone twin of
// the web's MESITA-4384). The screen decides nothing about money: the server
// opens ONE PaymentIntent on the place's account for its own amount (the
// capacity hold and every buy gate included), the wallet sheet confirms that
// PaymentIntent, and the same request id asks the server again to settle.
// The sheet shows the PaymentIntent's own amount, never the screen's.

/** The wallet this phone offers for the picked voucher, or none. Apple Pay
 *  needs the build's merchant id (MESITA-5914 sets it); either needs the
 *  device's wallet ready and the server's yes (Admin › Offers' switch, the
 *  voucher's gates). */
export function phoneWallet(o: {
  os: string;
  appleMerchantId: string | null;
  deviceReady: boolean;
  setup: ExpressSetup | null | undefined;
}): Wallet | null {
  const wallet: Wallet | null = o.os === "ios" ? "apple_pay" : o.os === "android" ? "google_pay" : null;
  if (!wallet || !o.deviceReady || !o.setup?.available) return null;
  if (wallet === "apple_pay" && !o.appleMerchantId) return null;
  return o.setup.wallets.includes(wallet) ? wallet : null;
}

/** Stripe's amount (the PaymentIntent's units) as Apple Pay's decimal text:
 *  whole units for a zero-decimal currency, else two decimals. */
export function walletAmountText(stripeAmount: number, currency: string): string {
  if (isZeroDecimalCurrency(currency)) return String(Math.round(stripeAmount));
  return (Math.round(stripeAmount) / 100).toFixed(2);
}

/** The wallet sheet's answer: paid, closed by the guest, or refused.
 *  `decline`: the bank refused the wallet's card; any other failure (the
 *  SDK, the merchant id, the device) is the app's, not the guest's card. */
export type SheetEnd = { end: "confirmed" } | { end: "cancelled" } | { end: "failed"; decline: boolean; code: string | null };

/** The Stripe SDK error fields that tell a bank's refusal apart (MESITA-5929). */
export type SheetError = { code?: string | null; declineCode?: string | null; stripeErrorCode?: string | null; type?: string | null };

const DECLINE_CODES = new Set(["card_declined", "expired_card", "incorrect_cvc", "insufficient_funds", "incorrect_number", "invalid_expiry_month", "invalid_expiry_year"]);

/** What a failed wallet sheet means: only a real card decline (Stripe's
 *  card_error, a decline code) is "declined"; the SDK not initialised, a
 *  merchant id mismatch, an unknown error read as the generic failure. */
export function sheetFailure(error: SheetError): SheetEnd {
  if (error.code === "Canceled") return { end: "cancelled" };
  const decline = error.type === "card_error" || !!error.declineCode || (!!error.stripeErrorCode && DECLINE_CODES.has(error.stripeErrorCode));
  return { end: "failed", decline, code: error.code ?? null };
}

/** How one wallet tap ended. `waiting`: the bank has not decided, or the
 *  settle's answer was lost after the sheet confirmed; the screen reads the
 *  purchase's status. `cancelled` (the guest closed the sheet), `declined`
 *  (the bank refused the wallet's card) and `failed` (the sheet itself broke)
 *  charged nothing; `released` says the server cancelled the PaymentIntent
 *  and freed its place_cap hold, so the purchase is closed. */
export type WalletPayEnd =
  | { end: "paid"; purchaseId: string; earlier: boolean }
  | { end: "waiting"; purchaseId: string; earlier: boolean }
  | { end: "cancelled" | "declined" | "failed"; purchaseId: string; released: boolean };

/** One wallet tap: open (or replay) the purchase, show the sheet on the
 *  server's PaymentIntent, then settle under the same request id. `open` is
 *  consumer-voucher-buy with `express: true` and the attempt's request id;
 *  it throws the server's refusals (place_cap, daily_limit …), which the
 *  screen says. `cancel` is consumer-voucher-cancel: every tap that ends
 *  unpaid before the settle releases the PaymentIntent and its hold, so the
 *  card path is free at once (MESITA-5929). */
export async function payWithWallet(deps: {
  open: () => Promise<{ purchaseId: string; step: ExpressStep; earlier: boolean }>;
  sheet: (step: ExpressStep & { client_secret: string; publishable_key: string; amount_cents: number }) => Promise<SheetEnd>;
  cancel: (purchaseId: string) => Promise<"cancelled" | "credited">;
}): Promise<WalletPayEnd> {
  const first = await deps.open();
  const settled = readStep(first);
  if (settled) return settled;
  const { step } = first;
  if (!step.client_secret || !step.publishable_key || typeof step.amount_cents !== "number") {
    return { end: "waiting", purchaseId: first.purchaseId, earlier: first.earlier };
  }
  // A sheet that throws (the SDK, its init) charged nothing the app knows of:
  // released like a failed sheet, never left open until the server's timeout.
  const sheet: SheetEnd = await deps
    .sheet({ ...step, client_secret: step.client_secret, publishable_key: step.publishable_key, amount_cents: step.amount_cents })
    .catch((): SheetEnd => ({ end: "failed", decline: false, code: null }));
  if (sheet.end === "cancelled") return release(deps, first.purchaseId, "cancelled");
  if (sheet.end === "failed") return release(deps, first.purchaseId, sheet.decline ? "declined" : "failed");
  // The same request id again: the server reads the PaymentIntent and settles.
  // A PaymentIntent back at requires_payment_method was declined; anything
  // else undecided is read until the bank answers. The sheet confirmed, so the
  // guest may already be charged: a settle with no answer (the network, a
  // 5xx, any refusal) waits on the purchase's own status, never "failed".
  let again: Awaited<ReturnType<typeof deps.open>>;
  try {
    again = await deps.open();
  } catch {
    return { end: "waiting", purchaseId: first.purchaseId, earlier: first.earlier };
  }
  if (again.step.status === "requires_payment_method") return release(deps, again.purchaseId, "declined");
  return readStep(again) ?? { end: "waiting", purchaseId: again.purchaseId, earlier: again.earlier || first.earlier };
}

/** Cancels the unpaid purchase. "credited": it went through meanwhile, so it
 *  is paid (an earlier purchase, not this tap's). No answer keeps it open. */
async function release(
  deps: { cancel: (purchaseId: string) => Promise<"cancelled" | "credited"> },
  purchaseId: string,
  end: "cancelled" | "declined" | "failed",
): Promise<WalletPayEnd> {
  const result = await deps.cancel(purchaseId).catch(() => null);
  if (result === "credited") return { end: "paid", purchaseId, earlier: true };
  return { end, purchaseId, released: result === "cancelled" };
}

function readStep(r: { purchaseId: string; step: ExpressStep; earlier: boolean }): WalletPayEnd | null {
  if (r.step.status === "succeeded") return { end: "paid", purchaseId: r.purchaseId, earlier: r.earlier };
  if (r.step.status === "processing") return { end: "waiting", purchaseId: r.purchaseId, earlier: r.earlier };
  return null;
}
