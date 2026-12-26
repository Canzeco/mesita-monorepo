// CHECK MY PAYMENT (MESITA-7728): what is true about one voucher purchase's
// money, for consumer-voucher-purchase-get's `check: true`. A read: it never
// credits, releases or cancels. Settling stays in voucher-purchase.ts and the
// paths that own it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { capabilityOn } from "../core/capabilities.ts";
import { errorMessage } from "../core/errors.ts";
import type { PurchaseCardRow, PurchaseStore } from "./purchase-pi.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type PurchaseStatus, storedPurchaseStatus } from "./voucher-purchase.ts";

/** MESITA-7728, "check my payment": what is TRUE about one purchase's money,
 *  for a guest who was mid-purchase (also while Payments is off, and after the
 *  app was closed). Four states, and nothing between them:
 *    confirmed    charged, and the credit is written
 *    charged      Stripe took the money; the credit is not written yet (the
 *                 Connect receiver or the settle cron writes it)
 *    not_charged  no money was taken: the purchase failed, expired, was
 *                 cancelled, its saved card was declined, or it still waits
 *                 on the guest's bank or wallet
 *    unknown      nobody can say yet: the bank is deciding, Stripe could not
 *                 be read, the row has no PaymentIntent yet, or the purchase
 *                 is under review and was never paid
 *  `can_finish`: the purchase is open and waits on the guest (the bank's
 *  check, the wallet sheet): the same request id sent again finishes it. Only
 *  ever true with not_charged; never with unknown, so a screen that follows
 *  it draws no pay button while the money's fate is not known. */
export type PaymentTruth = "confirmed" | "charged" | "not_charged" | "unknown";
export type PurchaseCheck = { payment: PaymentTruth; can_finish: boolean; status: PurchaseStatus };

/** One PaymentIntent status as the check reads it, by how the purchase pays
 *  (`paySource`: the row's pay_source; anything but "express" is a saved
 *  card, as an older row with none is). Pure.
 *
 *  `requires_payment_method` is two different things. On an EXPRESS purchase
 *  it is the normal state before the wallet sheet confirms (and after a
 *  wallet decline, when the same PaymentIntent takes another card): it waits
 *  on the guest. On a SAVED CARD the server confirmed the charge itself, so
 *  that status is a DECLINE (or a failed bank check): no money was taken and
 *  nothing can be finished; the buy's replay cancels it and releases the rows
 *  (voucher-card-steps.ts stepOf). The check only reads, so it says failed. */
export function intentTruth(status: unknown, paySource?: string | null): PurchaseCheck {
  if (status === "succeeded") return { payment: "charged", can_finish: false, status: "processing" };
  if (status === "canceled") return { payment: "not_charged", can_finish: false, status: "failed" };
  if (status === "requires_action" || status === "requires_confirmation") return { payment: "not_charged", can_finish: true, status: "requires_action" };
  if (status === "requires_payment_method") {
    return paySource === "express"
      ? { payment: "not_charged", can_finish: true, status: "requires_action" }
      : { payment: "not_charged", can_finish: false, status: "failed" };
  }
  return { payment: "unknown", can_finish: false, status: "processing" };
}

/** THE CHECK WRITES NOTHING (MESITA-7728). It reads the purchase's rows and,
 *  while they are open, its PaymentIntent on the place's account: no credit,
 *  no release, no cancel, whatever Stripe says. It takes only the store's
 *  reads, so it cannot write. Settling stays with the paths that own it (the
 *  receiver, the cron, the poll, the buy's replay), none of which reads a
 *  capability: a payment taken while Payments is off still lands. A failed
 *  Stripe read is `unknown`, never thrown. */
export async function checkPurchase(
  store: Pick<PurchaseStore, "followers">,
  stripe: StripeCall,
  row: PurchaseCardRow,
  opts?: { signal?: AbortSignal },
): Promise<PurchaseCheck> {
  const stored = storedPurchaseStatus([row, ...(await store.followers(row.id))]);
  if (stored === "paid") return { payment: "confirmed", can_finish: false, status: "paid" };
  if (stored === "failed" || stored === "expired") return { payment: "not_charged", can_finish: false, status: stored };
  const unknown: PurchaseCheck = { payment: "unknown", can_finish: false, status: "processing" };
  if (stored) return unknown;
  const piId = row.stripe_payment_intent_id;
  if (!piId || !row.stripe_account_id) return unknown;
  try {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, {
      stripeAccount: row.stripe_account_id,
      signal: opts?.signal,
    });
    return intentTruth(pi.status, row.pay_source);
  } catch (err) {
    console.error("[voucher-purchase] check_read", JSON.stringify({ purchase_id: row.id, error: errorMessage(err) }));
    return unknown;
  }
}

/** What the read adds to its answer. `can_buy_again`: this purchase ended
 *  unpaid (a declined saved card included) and Payments is on now, read here
 *  so the phone never decides it from a switch it remembers. */
export async function checkFields(admin: SupabaseClient, check: PurchaseCheck): Promise<{ payment: PaymentTruth; can_finish: boolean; can_buy_again: boolean }> {
  const ended = check.payment === "not_charged" && !check.can_finish;
  return { payment: check.payment, can_finish: check.can_finish, can_buy_again: ended && (await capabilityOn(admin, "payments")) };
}
