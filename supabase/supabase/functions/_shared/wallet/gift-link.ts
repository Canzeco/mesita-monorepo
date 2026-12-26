// The sender of an open gift reads its link's key again, opened from
// wallet_gifts.token_sealed (consumer-gift-link-get, MESITA-4390).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json, noStore } from "../core/http.ts";
import { isGiftToken } from "./gift.ts";
import { openGiftToken } from "./gift-seal.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";

/** `userId`'s own open gift `giftId` in this payments mode, with its link's
 *  key (`token: null` when the row has no sealed key); `env.serviceKey` opens
 *  the seal. */
export async function readOwnGiftLink(
  admin: SupabaseClient,
  env: { serviceKey: string },
  userId: string,
  giftId: string,
): Promise<Response> {
  const { data, error } = await admin
    .from("wallet_gifts")
    .select("id, place_id, amount_cents, currency, status, livemode, token_sealed")
    .eq("id", giftId)
    .eq("sender_id", userId)
    .maybeSingle();
  if (error) return failWithRequestId("consumer-gift-link-get", "Couldn't open your gift. Try again.", error.message);
  const gift = data as {
    id: string; place_id: string; amount_cents: number; currency: string;
    status: string; livemode: boolean; token_sealed: string | null;
  } | null;
  if (!gift || gift.status !== "open" || gift.livemode !== paymentsLivemode()) {
    return json({ ok: false, code: "gone", error: "That gift isn't open" }, 404);
  }

  const opened = await openGiftToken(gift.token_sealed, env.serviceKey);
  const token = isGiftToken(opened) ? opened : null;
  if (gift.token_sealed && !token) console.error("[consumer-gift-link-get] a sealed key did not open");
  const res = json({
    ok: true,
    gift_id: gift.id,
    place_id: gift.place_id,
    amount_cents: gift.amount_cents,
    currency: gift.currency,
    token,
  });
  return noStore(res);
}
