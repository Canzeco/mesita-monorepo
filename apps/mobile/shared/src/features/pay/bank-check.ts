import { handleNextAction } from "@/lib/stripe-sdk";

import { startStripe } from "@/lib/stripe";

import type { PrepayCardStep } from "./voucher-api";

/** The bank's check (3-D Secure) for a Prepay paid with a saved card,
 *  on the place's connected account. Resolves when the sheet
 *  closes; the purchase's status read then says how it ended. */
export async function runBankCheck(step: PrepayCardStep): Promise<void> {
  if (!step.client_secret || !step.publishable_key) throw new Error("no_bank_check");
  await startStripe({ publishableKey: step.publishable_key, stripeAccountId: step.stripe_account });
  const { error } = await handleNextAction(step.client_secret);
  if (error) throw new Error(error.code);
}
