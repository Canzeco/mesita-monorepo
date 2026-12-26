// The sender takes back a credit link nobody took yet
// (consumer-gift-take-back, MESITA-3292).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { giftRefusalStatus } from "./gift.ts";
import { tellPlace } from "../business/place-live.ts";

/** `userId` takes back their own gift `giftId` (wallet_take_back_gift); the
 *  place's Gifts page is told when the link was taken back now. */
export async function takeBackGift(
  admin: SupabaseClient,
  userId: string,
  giftId: string,
): Promise<Response> {
  const { data, error } = await admin.rpc("wallet_take_back_gift", { p_gift_id: giftId, p_sender_id: userId });
  if (error) {
    console.error("[consumer-gift-take-back] rpc", error.message);
    return json({ ok: false, error: "Couldn't take it back. Try again." }, 500);
  }
  const res = data as { ok: boolean; code?: string; outcome?: string; gift_id?: string; amount_cents?: number; currency?: string };
  console.log("[consumer-gift-take-back]", JSON.stringify({ outcome: res.outcome ?? res.code }));
  if (!res.ok) {
    return json({
      ok: false,
      code: res.code,
      error: res.code === "claimed" ? "Your friend already took it" : "That link isn't yours",
    }, giftRefusalStatus(res.code));
  }
  // MESITA-5892: the link taken back moves the gift's status on the place's Gifts page.
  if (res.outcome === "taken_back") await tellPlace(admin, "gift", giftId);
  return json({ ok: true, outcome: res.outcome, gift_id: res.gift_id, amount_cents: res.amount_cents, currency: res.currency });
}
