// Supabase Edge Function — consumer-gift-take-back
//
// MESITA-3292: the sender takes back a credit link nobody took yet. The
// credit returns to their balance at the same place, Available at once
// (wallet_take_back_gift); the link then gives nothing.
//
// Body: { gift_id: uuid }
// Response: { ok: true, outcome: "taken_back" | "already_taken_back",
//             gift_id, amount_cents, currency }
//   400 · 401 sign_in · 404 gone (not the caller's) · 409 claimed · 500

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { takeBackGift } from "../_shared/wallet/gift-take-back.ts";

serveJson("consumer-gift-take-back", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to take it back" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const giftId = bodyRes.body.gift_id;
  if (!isUuid(giftId)) return json({ ok: false, error: "gift_id must be a uuid" }, 400);

  return await takeBackGift(admin, user.id, giftId);
});
