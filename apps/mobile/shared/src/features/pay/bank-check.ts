import { handleNextAction, handleNextActionForSetup } from "@stripe/stripe-react-native";

import { startStripe } from "@/lib/stripe";

import type { PrepayCardStep } from "./voucher-api";

/** The bank's check (3-D Secure) for a Prepay paid with a saved card: the web's
 *  handleNextAction, on the place's connected account. Resolves when the sheet
 *  closes; the purchase's status read then says how it ended. */
export async function runBankCheck(step: PrepayCardStep): Promise<void> {
  if (!step.client_secret || !step.publishable_key) throw new Error("no_bank_check");
  await startStripe({ publishableKey: step.publishable_key, stripeAccountId: step.stripe_account });
  const { error } = await handleNextAction(step.client_secret);
  if (error) throw new Error(error.code);
}

/** The bank's check of a saved card at Send bid (MESITA-6760): a SetupIntent on
 *  Mesita's own account, MX$0. Throws when the guest leaves it or the bank
 *  says no; the server reads the result from Stripe, never from here. */
export async function runCardCheck(step: { clientSecret: string; publishableKey: string }): Promise<void> {
  await startStripe({ publishableKey: step.publishableKey });
  const { error } = await handleNextActionForSetup(step.clientSecret);
  if (error) throw new Error(error.code);
}
