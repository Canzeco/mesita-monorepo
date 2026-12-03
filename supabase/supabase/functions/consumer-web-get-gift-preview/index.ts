// Supabase Edge Function — consumer-web-get-gift-preview
//
// MESITA-4229: a friend's gift link, before sign-in. A signed-out friend who
// taps <origin>/wallet/gift/<token> lands on sign-in with `?next=`; this
// read lets that page and its link card say "$200.00MX of credit at
// Orinoco. Sign in to take it." Public (no session yet) and narrow: an open
// or claimed link of this payments mode answers with its state, amount,
// currency, place and sender (MESITA-4367: a claimed link's card says
// "Claimed"); anything else (unknown, taken back, the other mode) is one 404
// `gone`. Never the recipient or an id. The place name is
// read with the anon client, like consumer-web-get-pay-place-name, so a
// place the public catalog hides answers place: null.
//
// Body: { token: string }
// Response: { ok: true, gift: { status: "open" | "claimed", amount_cents, currency,
//             place: { name, photo } | null, sender: { firstName, photo } | null } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isGiftToken } from "../_shared/wallet/gift.ts";
import { previewGift } from "../_shared/wallet/gift-link-preview.ts";

serveJson("consumer-web-get-gift-preview", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const token = bodyRes.body.token;
  if (!isGiftToken(token)) return json({ ok: false, error: "token must be a credit link's key" }, 400);

  return await previewGift(env, admin, token);
});
