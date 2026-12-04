// Supabase Edge Function — consumer-pay-method-set
//
// MESITA-4502: the Pay tab's one saved way. card, apple_pay, or google_pay.
// Writes only the signed-in consumer. Cash is not a stored method.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { PAY_METHODS, type PayMethod, writeConsumerPayMethod } from "../_shared/consumers/consumer-doc.ts";

const METHODS = new Set<string>(PAY_METHODS);

serveJson("consumer-pay-method-set", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to choose how you pay" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const method = bodyRes.body.pay_method;
  if (typeof method !== "string" || !METHODS.has(method)) {
    return json({ ok: false, code: "bad_method", error: "Choose a card, Apple Pay, or Google Pay." }, 400);
  }
  const r = await writeConsumerPayMethod(ctx.admin, ctx.user.id, method as PayMethod);
  if (!r.ok) return json({ ok: false, code: "write_failed", error: "Could not save. Try again." }, 500);
  if (!r.found) return json({ ok: false, code: "bad_method", error: "Choose a card, Apple Pay, or Google Pay." }, 400);
  return json({ ok: true, pay_method: method });
});
