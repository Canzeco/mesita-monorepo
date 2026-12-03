// One Business › Payments switch set (business-web-set-payment, MESITA-3296;
// moved from its index.ts, MESITA-5448). The one writer of place_payment_settings.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isOfferSwitchKey, needsStripe, type PaymentKey, readAccount, readContract, readSettings, stripeStateOf } from "./payments.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { anyOfferOn, guardRefusal, NEEDS_STRIPE, offerGate, offerPatch } from "./payment-offers.ts";

const OFFERS_ON = { ok: false, code: "offers_on", error: "Turn the offers off first: they need card payments." };

/** 500 with an id the owner can send; the Postgres text stays in the log. */
function internal(where: string, err: unknown): Response {
  const requestId = crypto.randomUUID();
  console.error("[business-web-set-payment] internal", JSON.stringify({ request_id: requestId, where, error: errorMessage(err) }));
  return json({
    ok: false,
    code: "internal",
    request_id: requestId,
    error: `Something went wrong. Try again; if it repeats, send Mesita this code: ${requestId}.`,
  }, 500);
}

/** Sets one switch for a place the caller manages and answers every setting. */
export async function setPaymentSwitch(
  admin: SupabaseClient,
  ctx: { placeId: string; userId: string },
  key: PaymentKey,
  enabled: boolean,
): Promise<Response> {
  const { placeId, userId } = ctx;
  let patch: Record<string, unknown>;
  try {
    const current = await readSettings(admin, placeId);
    const on = enabled;
    if (isOfferSwitchKey(key)) {
      if (on) {
        const [contract, account] = await Promise.all([readContract(admin, placeId), readAccount(admin, placeId)]);
        const refused = offerGate(on, () => contract, () => stripeStateOf(account, paymentsLivemode()));
        if (refused) return json(refused, 409);
      }
      patch = offerPatch(current, key, on);
    } else {
      if (key === "stripe_payments" && !on && anyOfferOn(current)) return json(OFFERS_ON, 409);
      if (on && needsStripe(key)) {
        const account = await readAccount(admin, placeId);
        if (stripeStateOf(account, paymentsLivemode()) !== "charging") return json(NEEDS_STRIPE, 409);
      }
      patch = { [key]: on };
    }
  } catch (err) {
    return internal("read", err);
  }

  // Update the row, insert only when there is none (MESITA-3603): an upsert's
  // INSERT half is CHECKed before ON CONFLICT, with the column defaults.
  const stamp = { ...patch, updated_at: new Date().toISOString(), updated_by: userId };
  const updated = await admin.from("place_payment_settings").update(stamp).eq("place_id", placeId).select("place_id");
  const { error } = updated.error || (updated.data?.length ?? 0) > 0
    ? updated
    : await admin.from("place_payment_settings").insert({ place_id: placeId, ...stamp });
  if (error) {
    // The SQL guards answer in their own words; say the owner's step.
    const refusal = guardRefusal(error.message);
    if (refusal) return json(refusal.body, refusal.status);
    return internal("place_payment_settings", error.message);
  }

  try {
    return json({ ok: true, settings: await readSettings(admin, placeId) });
  } catch (err) {
    return internal("reread", err);
  }
}
