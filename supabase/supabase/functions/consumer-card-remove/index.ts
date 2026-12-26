// Supabase Edge Function — consumer-card-remove
//
// MESITA-3523: Remove on a saved card's sheet. Detaches the card from the
// guest's platform customer. The card must be on the caller's own customer
// (the id from the browser is checked with Stripe). Any such card may go:
// nothing renews on a saved card (MESITA-5423), and Pro is paid by its own
// Checkout. A card already gone answers ok: removing is idempotent.
//
// Body: { payment_method_id: string }
// Response: { ok: true }
//   400 (malformed id) · 401 sign_in · 404 not_found ·
//   503 payments_unavailable (Stripe not configured) · 502 remove_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { removeCard } from "../_shared/wallet/cards.ts";

const PM_ID = /^pm_[A-Za-z0-9]{6,64}$/;

serveJson("consumer-card-remove", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to remove a card" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const pmId = bodyRes.body.payment_method_id;
  if (typeof pmId !== "string" || !PM_ID.test(pmId)) return json({ ok: false, error: "payment_method_id is not a card id" }, 400);

  return await removeCard(ctx, pmId);
});
