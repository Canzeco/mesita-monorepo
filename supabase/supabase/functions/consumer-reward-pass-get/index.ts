// Supabase Edge Function — consumer-reward-pass-get
//
// MESITA-7706: the guest's own Rewards card as a wallet pass. Apple gets the
// signed .pkpass itself; Google gets the "Save to Google Wallet" link, after
// the card is written to Google.
//
// Body: { place_id: uuid, wallet: "apple" | "google" }
// Response: apple: the pass, Content-Type application/vnd.apple.pkpass
//           google: { ok: true, url }
//   400 a malformed body · 401 sign_in · 404 no_card (not this guest's card)
//   409 no_pass (the card shows no QR now: off, paused or left)
//   503 not_configured (that wallet's secrets are not set: the body holds
//   that code and nothing else) · 503 not_ready (REWARD_CARD_SECRET)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { guestPass } from "../_shared/rewards/pass-get.ts";

serveJson("consumer-reward-pass-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to add your card to a wallet" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await guestPass({ fnName: "consumer-reward-pass-get", env: ctx.env, admin: ctx.admin }, ctx.user.id, bodyRes.body);
  } catch (err) {
    return failWithRequestId("consumer-reward-pass-get", "Couldn't make the pass. Try again.", err);
  }
});
