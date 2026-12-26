// THE CHECKOUT'S LEGAL LINES, READ FROM THE DATABASE (split from
// checkout-copy.ts, MESITA-7455, so that file stays a leaf with no imports
// that Mesita Business's tests can read). READ never refuses: see there.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { errorMessage } from "../core/errors.ts";
import { CHECKOUT_COPY_DEFAULTS, type CheckoutCopy, checkoutCopyFrom } from "./checkout-copy.ts";

/** The four lines in force. Never fails: a read that does not come back
 *  answers the defaults. */
export async function readCheckoutCopy(admin: SupabaseClient): Promise<CheckoutCopy> {
  try {
    const { data, error } = await admin.from("app_texts").select("key, language, value").eq("app", "checkout");
    if (!error) return checkoutCopyFrom(data ?? []);
    console.error("[checkout-copy] read failed; printing the default lines", error.message);
  } catch (e) {
    console.error("[checkout-copy] read failed; printing the default lines", errorMessage(e));
  }
  return structuredClone(CHECKOUT_COPY_DEFAULTS);
}

/** MESITA-5670: the no-refunds line for what a place pays Mesita (adding a
 *  place, Premier), both languages. Never fails. */
export async function readPlaceNoRefund(admin: SupabaseClient): Promise<CheckoutCopy["place_no_refund"]> {
  return (await readCheckoutCopy(admin)).place_no_refund;
}
