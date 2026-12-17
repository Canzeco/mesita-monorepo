// Supabase Edge Function — consumer-gift-claim
//
// MESITA-3292: a friend opens a credit link (<origin>/wallet/gift/<token>)
// signed in. With `look: true` it only reads the link: how much, at which
// place, whether it is still open, and whether it is the caller's own
// link. Without it, it takes the credit (wallet_claim_gift: once, never by
// the sender, never across test and live); the credit is Available at once
// at that place only.
//
// A gift is claimed by its link only: a body without a link's key is a 400.
//
// Body: { token: string (the 6-character code, MESITA-4390, or an older
//         22-character base64url key), look?: true }
// Response (look): { ok: true, gift: { status: open | claimed | taken_back,
//                    amount_cents, currency, mine, yours,
//                    place: { id, slug, name, photo, boost_tier, mesita_pay } | null }, test_mode }
//   mine: the caller sent it; yours: the caller already took it.
// Response (claim): { ok: true, outcome: "claimed" | "already_claimed",
//                     gift_id, place_id, amount_cents, currency, test_mode }
//   400 · 401 sign_in · 404 gone · 409 claimed | taken_back | own_gift |
//   guest_cap (MESITA-7247: the gift would pass what one guest may hold at
//   the place; it stays open; +held_cents, limit_cents, currency) · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isGiftToken } from "../_shared/wallet/gift.ts";
import { claimCredit } from "../_shared/wallet/gift-claim.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("consumer-gift-claim", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to take this credit" });
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  const userId = user.id;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const livemode = paymentsLivemode();
  const token = bodyRes.body.token;
  if (!isGiftToken(token)) return json({ ok: false, error: "token must be a credit link's key" }, 400);

  return await claimCredit(admin, env, userId, { token, look: bodyRes.body.look === true, livemode });
});
