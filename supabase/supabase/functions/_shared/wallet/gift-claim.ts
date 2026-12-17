// A friend reads (`look`) or takes a credit link, behind the per-guest cap
// on wrong keys (consumer-gift-claim, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { GIFT_MISS_CAP, giftGuardAttempt, giftGuardHit, giftRefusalStatus, upgradeLegacyGiftHash } from "./gift.ts";
import { hmacGiftToken } from "./gift-seal.ts";
import { readWalletPlaces } from "./wallet.ts";
import { tellPlace } from "../business/place-live.ts";

const REFUSAL: Record<string, string> = {
  gone: "That link isn't here.",
  claimed: "Someone already took this credit.",
  taken_back: "Your friend took this credit back.",
  own_gift: "This is your own link. Send it to a friend.",
  guest_cap: "That's more credit than you can hold at this place. Spend some there first, then take it.",
  too_many_tries: "Too many wrong links. Try again in an hour.",
};

/** `userId` looks at or takes the link whose key is `token`; `env.serviceKey`
 *  hashes the key. */
export async function claimCredit(
  admin: SupabaseClient,
  env: { serviceKey: string },
  userId: string,
  input: { token: string; look: boolean; livemode: boolean },
): Promise<Response> {
  const { token, livemode } = input;
  const tokenHash = await hmacGiftToken(token, env.serviceKey);
  // A 6-character key can be guessed, so wrong keys are capped per guest
  // (MESITA-4390): the attempt is counted and the cap checked in one call
  // BEFORE the lookup, so parallel guesses cannot all pass it; past the cap
  // nothing is looked up for an hour. A key that is a real link is given
  // back (giftGuardHit), so only wrong keys count.
  const bucket = `c:${userId}`;
  const verdict = await giftGuardAttempt(admin, bucket, GIFT_MISS_CAP.guest);
  if (verdict === "capped") return json({ ok: false, code: "too_many_tries", error: REFUSAL.too_many_tries }, 429);
  if (verdict === "down") return json({ ok: false, error: "Couldn't open the link. Try again." }, 500);

  if (input.look) {
    const gift = await lookGift(admin, token, tokenHash);
    if (gift instanceof Response) return gift;
    if (!gift) return json({ ok: false, code: "gone", error: REFUSAL.gone }, 404);
    await giftGuardHit(admin, bucket);
    if (gift.livemode !== livemode) return json({ ok: false, code: "gone", error: REFUSAL.gone }, 404);
    const placesRes = await readWalletPlaces(admin, [gift.place_id]);
    return json({
      ok: true,
      gift: {
        status: gift.status,
        amount_cents: gift.amount_cents,
        currency: gift.currency,
        mine: gift.sender_id === userId,
        yours: gift.recipient_id === userId,
        place: placesRes.ok ? (placesRes.places.get(gift.place_id) ?? null) : null,
      },
      test_mode: !livemode,
    });
  }

  let { data, error } = await takeGift(admin, tokenHash, userId, livemode);
  // A key stored under the old SHA-256 is moved to its HMAC once, then taken.
  if (!error && (data as { code?: string } | null)?.code === "gone" && await upgradeLegacyGiftHash(admin, token, tokenHash)) {
    ({ data, error } = await takeGift(admin, tokenHash, userId, livemode));
  }
  // Only a key no gift ever had stays counted.
  if ((data as { code?: string } | null)?.code !== "gone") await giftGuardHit(admin, bucket);
  // MESITA-5892: a link taken now moves the gift's status on the place's
  // Gifts page; a second tap (already_claimed) moved nothing.
  const took = data as { ok?: boolean; outcome?: string; gift_id?: unknown; place_id?: unknown } | null;
  if (!error && took?.ok === true && took.outcome === "claimed" && typeof took.gift_id === "string") {
    await tellPlace(admin, "gift", took.gift_id, typeof took.place_id === "string" ? took.place_id : null);
  }
  return answer(data, error, livemode);
}

type GiftLook = {
  place_id: string; amount_cents: number; currency: string; status: string;
  sender_id: string | null; recipient_id: string | null; livemode: boolean;
};

/** The gift under `tokenHash`, or under the key's legacy SHA-256 (moved onto
 *  the HMAC when found); null when none; a 500 Response when the read fails. */
async function lookGift(admin: SupabaseClient, token: string, tokenHash: string): Promise<GiftLook | null | Response> {
  const read = () =>
    admin
      .from("wallet_gifts")
      .select("place_id, amount_cents, currency, status, sender_id, recipient_id, livemode")
      .eq("token_hash", tokenHash)
      .maybeSingle();
  let { data, error } = await read();
  if (!error && !data && await upgradeLegacyGiftHash(admin, token, tokenHash)) ({ data, error } = await read());
  if (error) return json({ ok: false, error: `gift: ${error.message}` }, 500);
  return (data as GiftLook | null) ?? null;
}

function takeGift(admin: SupabaseClient, tokenHash: string, userId: string, livemode: boolean) {
  return admin.rpc("wallet_claim_gift", { p_token_hash: tokenHash, p_recipient_id: userId, p_livemode: livemode });
}

function answer(data: unknown, error: { message: string } | null, livemode: boolean): Response {
  if (error) {
    console.error("[consumer-gift-claim] rpc", error.message);
    return json({ ok: false, error: "Couldn't take the credit. Try again." }, 500);
  }
  const res = data as {
    ok: boolean; code?: string; outcome?: string; gift_id?: string; place_id?: string;
    amount_cents?: number; currency?: string; held_cents?: number; limit_cents?: number;
  };
  console.log("[consumer-gift-claim]", JSON.stringify({ outcome: res.outcome ?? res.code }));
  if (!res.ok) {
    return json({
      ok: false,
      code: res.code,
      error: REFUSAL[res.code ?? ""] ?? "Couldn't take the credit",
      ...(res.code === "guest_cap" ? { held_cents: res.held_cents, limit_cents: res.limit_cents, currency: res.currency } : {}),
    }, giftRefusalStatus(res.code));
  }
  return json({
    ok: true,
    outcome: res.outcome,
    gift_id: res.gift_id,
    place_id: res.place_id,
    amount_cents: res.amount_cents,
    currency: res.currency,
    test_mode: !livemode,
  });
}
