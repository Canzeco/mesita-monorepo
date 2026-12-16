// Supabase Edge Function — consumer-guarantor-debt-get
//
// MESITA-7130: what the place a person signed for owes Mesita, once its
// Commerce account ended. Only that person reads it. Dark behind the
// `commerce_terminate` flag.
//
// Body:     { key } (their own link's key) or { commerce_account_id } (their
//           notice's)
// Response: { ok: true, debt: { commerce_account_id, place_name, status:
//             payment_due | in_collection | clearing | settled, owed_cents,
//             currency, ended_at, signed_at, quote: { fee_cents, late_cents,
//             total_cents } | null, blocked: string | null, payment: { status,
//             total_cents, available_on, paid_at } | null } }
// Errors:   bad_request 400 · not_available (the flag) 404 · not_found 404
//           (not theirs, or the account is open)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readGuarantorDebt } from "../_shared/business/guarantor-debt.ts";

serveJson("consumer-guarantor-debt-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to continue" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await readGuarantorDebt(ctx.admin, ctx.user.id, bodyRes.body);
  } catch (err) {
    return failWithRequestId("consumer-guarantor-debt-get", "Couldn't read this. Try again.", err);
  }
});
