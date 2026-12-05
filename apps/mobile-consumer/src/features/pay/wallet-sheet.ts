import { confirmPlatformPayPayment, initStripe, isPlatformPaySupported, PlatformPay } from "@stripe/stripe-react-native";

import { env } from "@/lib/env";

import type { ExpressStep } from "./api";
import { type SheetEnd, walletAmountText } from "./wallet-pay";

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
  await initStripe({
    publishableKey: step.publishable_key,
    stripeAccountId: step.stripe_account ?? undefined,
    merchantIdentifier: env.appleMerchantId ?? undefined,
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
  if (error.code === "Canceled") return { end: "cancelled" };
  return { end: "failed", code: error.code ?? null };
}
