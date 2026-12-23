import { confirmPlatformPayPayment, isPlatformPaySupported, PlatformPay } from "@stripe/stripe-react-native";

import { env } from "@/lib/env";
import { startStripe } from "@/lib/stripe";

import type { ExpressStep } from "./voucher-api";
import { type SheetEnd, sheetFailure, walletAmountText } from "./wallet-pay";

// The native wallet sheet (Stripe's platform pay) on the place's connected
// account: the PaymentIntent the server opened, for its own amount.

/** Whether this phone's wallet can pay: a native failure reads as no. */
export function walletReady(testEnv: boolean): Promise<boolean> {
  return isPlatformPaySupported({ googlePay: { testEnv } }).catch(() => false);
}

export async function showWalletSheet(
  step: ExpressStep & { client_secret: string; publishable_key: string; amount_cents: number },
  o: { country: string; currency: string; label: string; testEnv: boolean },
): Promise<SheetEnd> {
  await startStripe({
    publishableKey: step.publishable_key,
    stripeAccountId: step.stripe_account,
    merchantIdentifier: env.appleMerchantId,
  });
  const currencyCode = o.currency.toUpperCase();
  const merchantCountryCode = o.country.toUpperCase();
  const { error } = await confirmPlatformPayPayment(step.client_secret, {
    applePay: {
      merchantCountryCode,
      currencyCode,
      cartItems: [{ paymentType: PlatformPay.PaymentType.Immediate, label: o.label, amount: walletAmountText(step.amount_cents, o.currency) }],
    },
    googlePay: { testEnv: o.testEnv, merchantCountryCode, currencyCode, merchantName: o.label },
  });
  if (!error) return { end: "confirmed" };
  // Only a real card decline reads "declined" (MESITA-5929). A throw from
  // initStripe or the sheet reaches payWithWallet, which releases the hold.
  return sheetFailure(error);
}
