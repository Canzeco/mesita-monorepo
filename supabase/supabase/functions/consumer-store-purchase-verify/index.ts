// Supabase Edge Function — consumer-store-purchase-verify
//
// MESITA-7583: the phone app sends the store's signed receipt after Apple's
// or Google's own sheet sold Add a place (place_add, US$20) or a year of
// Premier (premier_year, US$200). Behind the store_purchases flag, which is
// off: the phone shows no store sheet and sells through Stripe as before.
//
// Body: { store: "apple" | "google", product: "place_add" | "premier_year",
//         receipt: string }  Apple's signed transaction (JWS) or Google's
//         purchase token.
// Response (_shared/store/store-purchase.ts decides):
//   404 { ok: false, code: "not_available" }  the flag is off
//   400 { ok: false, code: "invalid" | "invalid_receipt" }
//   503 { ok: false, code: "not_configured", env_var }  no store keys
//   503 { ok: false, code: "not_built" }  keys set, the check is not written yet
//   409 { ok: false, code: "not_yours" }  the store transaction is another guest's
//   200 { ok: true, status: "verified" | "granted" | "refunded", granted?, replayed }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { storeDeps } from "../_shared/store/store-deps.ts";
import { receiveStorePurchase } from "../_shared/store/store-purchase.ts";

serveJson("consumer-store-purchase-verify", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  const answer = await receiveStorePurchase(storeDeps(ctx.admin), ctx.user.id, bodyRes.body);
  return json(answer.body, answer.status);
});
