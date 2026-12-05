// A place's onboarding state (MESITA-5549, Genesis A1): a place sells credits
// only after Stripe Connect, a signed Credit Account and an approved credit
// line, in that order. The three steps are read from the rows that already
// say them; nothing is stored, so the state can never drift from the data:
//
//   stripe_ready           place_payment_accounts charges in the payments
//                          mode (stripeStateOf "charging", the voucher sale's rule)
//   credit_account_signed  a live loyalty_cards_contracts row at the current
//                          terms version (readContract `signed`, the Offers
//                          switch's rule; an outdated signature reads false)
//   has_approved_line      place_credit_lines_live has a row: approved, not
//                          ended, this mode, the place's currency
//
// The mode is always the payments one (PAYMENTS_STRIPE_MODE), never Premier's
// (STRIPE_MODE): it is read here so no caller can pass the wrong one.
//
// Readers: business-place-get. The Onboard page, the sidebar gate and the
// server-side order check read this too (later issues).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { paymentsLivemode, type ReadEnv } from "../integrations/stripe/stripe.ts";
import { readContract, stripeStateByPlace } from "./payments.ts";

/** Each step is `null` when its read failed: "unknown", never a false "no"
 *  (as `can_sell` has always answered). */
export type OnboardingState = {
  stripe_ready: boolean | null;
  credit_account_signed: boolean | null;
  has_approved_line: boolean | null;
};

async function hasApprovedLine(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean | null> {
  const { data, error } = await admin.rpc("place_credit_lines_live", { p_place_id: placeId, p_livemode: livemode }).select("id").limit(1);
  if (error) {
    console.error(`[onboarding-state] place_credit_lines_live (${placeId}): ${error.message}`);
    return null;
  }
  return ((data ?? []) as unknown[]).length > 0;
}

/** One place's three steps, read together. Never throws. `read` is the env
 *  reader, a parameter only so a test can set the two Stripe modes apart. */
export async function readOnboardingState(admin: SupabaseClient, placeId: string, read?: ReadEnv): Promise<OnboardingState> {
  const livemode = paymentsLivemode(read);
  const [stripe, signed, line] = await Promise.all([
    stripeStateByPlace(admin, [placeId], livemode),
    readContract(admin, placeId).then((c) => c.signed).catch((err) => {
      console.error(`[onboarding-state] contract (${placeId}): ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
    hasApprovedLine(admin, placeId, livemode).catch((err) => {
      console.error(`[onboarding-state] line (${placeId}): ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
  ]);
  return {
    stripe_ready: stripe ? stripe.get(placeId) === "charging" : null,
    credit_account_signed: signed,
    has_approved_line: line,
  };
}
