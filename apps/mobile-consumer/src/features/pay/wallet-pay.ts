import { isZeroDecimalCurrency } from "@/generated/shared/lib/money";

import type { ExpressSetup, ExpressStep, Wallet } from "./api";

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

/** The wallet sheet's answer: paid, closed by the guest, or refused. */
export type SheetEnd = { end: "confirmed" } | { end: "cancelled" } | { end: "failed"; code: string | null };

/** How one wallet tap ended. `waiting`: the bank has not decided; the screen
 *  reads the purchase's status. `cancelled`: the guest closed the sheet and
 *  nothing was charged. */
export type WalletPayEnd =
  | { end: "paid"; purchaseId: string; earlier: boolean }
  | { end: "waiting"; purchaseId: string; earlier: boolean }
  | { end: "cancelled"; purchaseId: string }
  | { end: "declined"; purchaseId: string };

/** One wallet tap: open (or replay) the purchase, show the sheet on the
 *  server's PaymentIntent, then settle under the same request id. `open` is
 *  consumer-voucher-buy with `express: true` and the attempt's request id;
 *  it throws the server's refusals (place_cap, daily_limit …), which the
 *  screen says. */
export async function payWithWallet(deps: {
  open: () => Promise<{ purchaseId: string; step: ExpressStep; earlier: boolean }>;
  sheet: (step: ExpressStep & { client_secret: string; publishable_key: string; amount_cents: number }) => Promise<SheetEnd>;
}): Promise<WalletPayEnd> {
  const first = await deps.open();
  const settled = readStep(first);
  if (settled) return settled;
  const { step } = first;
  if (!step.client_secret || !step.publishable_key || typeof step.amount_cents !== "number") {
    return { end: "waiting", purchaseId: first.purchaseId, earlier: first.earlier };
  }
  const sheet = await deps.sheet({ ...step, client_secret: step.client_secret, publishable_key: step.publishable_key, amount_cents: step.amount_cents });
  if (sheet.end === "cancelled") return { end: "cancelled", purchaseId: first.purchaseId };
  if (sheet.end === "failed") return { end: "declined", purchaseId: first.purchaseId };
  // The same request id again: the server reads the PaymentIntent and settles.
  // A PaymentIntent back at requires_payment_method was declined; anything
  // else undecided is read until the bank answers.
  const again = await deps.open();
  if (again.step.status === "requires_payment_method") return { end: "declined", purchaseId: again.purchaseId };
  return readStep(again) ?? { end: "waiting", purchaseId: again.purchaseId, earlier: again.earlier || first.earlier };
}

function readStep(r: { purchaseId: string; step: ExpressStep; earlier: boolean }): WalletPayEnd | null {
  if (r.step.status === "succeeded") return { end: "paid", purchaseId: r.purchaseId, earlier: r.earlier };
  if (r.step.status === "processing") return { end: "waiting", purchaseId: r.purchaseId, earlier: r.earlier };
  return null;
}
