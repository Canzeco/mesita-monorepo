// The guest sends some of their credit at one place as a one-time link
// (consumer-gift-send, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { GIFT_CODE_DRAWS, GIFT_MAX_OPEN, giftRefusalStatus, mintGiftToken, type SendInput } from "./gift.ts";
import { hmacGiftToken, sealGiftToken } from "./gift-seal.ts";
import { MONEY_CURRENCY } from "./money.ts";
import { readMoneyConfig, sendingOn } from "./money-config.ts";
import { readVoucherPlace } from "./wallet.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { COMMERCE_ENDED_GUEST, commerceEnded } from "../business/commerce-accounts.ts";
import { tellPlace } from "../business/place-live.ts";

/** `userId` sends `input`; `env.serviceKey` seals the link's key. */
export async function sendCredit(
  admin: SupabaseClient,
  env: { serviceKey: string },
  userId: string,
  input: SendInput,
): Promise<Response> {
  const livemode = paymentsLivemode();
  const config = await readMoneyConfig(admin);
  if (!sendingOn(config, livemode)) {
    return json({ ok: false, code: "not_live", error: "Sending credit isn't open yet" }, 409);
  }

  const placeRes = await readVoucherPlace(admin, input.placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  // Its own refusal (MESITA-6198): "gone" on a link reads "That link isn't here".
  if (!placeRes.place) return json({ ok: false, code: "place_gone", error: "That place isn't here" }, 404);
  const currency = String(placeRes.place.currency ?? MONEY_CURRENCY).toLowerCase();

  // A short key is drawn at random; one any gift ever had is refused
  // (code_taken) and drawn again (MESITA-4390).
  let token = "";
  let data: unknown = null;
  let error: { message: string } | null = null;
  for (let draw = 0; draw < GIFT_CODE_DRAWS; draw++) {
    token = mintGiftToken();
    ({ data, error } = await admin.rpc("wallet_send_credit", {
      p_sender_id: userId,
      p_place_id: input.placeId,
      p_amount_cents: input.amountCents,
      p_currency: currency,
      p_livemode: livemode,
      p_request_id: input.requestId,
      p_token_hash: await hmacGiftToken(token, env.serviceKey),
      p_max_open: GIFT_MAX_OPEN,
      p_token_sealed: await sealGiftToken(token, env.serviceKey),
    }));
    if (error || (data as { code?: string } | null)?.code !== "code_taken") break;
  }
  if (!error && (data as { code?: string } | null)?.code === "code_taken") {
    error = { message: `no free key after ${GIFT_CODE_DRAWS} draws` };
  }
  if (error) {
    console.error("[consumer-gift-send] rpc", error.message);
    return json({ ok: false, error: "Couldn't send. Try again.", request_id: input.requestId }, 500);
  }
  const res = data as {
    ok: boolean; code?: string; outcome?: string; gift_id?: string; amount_cents?: number;
    currency?: string; spendable_cents?: number;
  };
  console.log("[consumer-gift-send]", JSON.stringify({ outcome: res.outcome ?? res.code, place_id: input.placeId }));
  // MESITA-5892: a new link is a new row on the place's Gifts page; a replay
  // of the same request (already_sent) is not.
  if (res.ok && res.outcome === "sent" && typeof res.gift_id === "string") await tellPlace(admin, "gift", res.gift_id, input.placeId);
  if (!res.ok) {
    if (res.code === "insufficient" && await commerceEnded(admin, input.placeId)) return json(COMMERCE_ENDED_GUEST, 409);
    return json({
      ok: false,
      code: res.code,
      error: res.code === "insufficient" ? "That's more than you can send here" : "Couldn't send that",
      ...(res.spendable_cents !== undefined ? { spendable_cents: res.spendable_cents } : {}),
      ...(res.gift_id ? { gift_id: res.gift_id } : {}),
      // The limit the apps' refusal names, so no app hard-codes it (MESITA-6060).
      ...(res.code === "too_many_open" ? { max_open: GIFT_MAX_OPEN } : {}),
    }, giftRefusalStatus(res.code));
  }
  return json({
    ok: true,
    outcome: res.outcome,
    gift_id: res.gift_id,
    amount_cents: res.amount_cents,
    currency: res.currency,
    token: res.outcome === "sent" ? token : null,
    test_mode: !livemode,
  });
}
