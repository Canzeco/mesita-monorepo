// Supabase Edge Function — consumer-guarantor-debt-start
//
// MESITA-7130: the guarantor pays what the place they signed for owes, whole,
// on the same Stripe Checkout as the owner (business-commerce-debt-start).
// Nothing is paid here. Dark behind the `commerce_terminate` flag.
//
// Body:     { key } or { commerce_account_id }, with { return_url, lang?:
//             "en" | "es-MX" | "pt-BR" }
// Response: as business-commerce-debt-start
// Errors:   not_found 404 (not theirs, or the account is open), and
//           business-commerce-debt-start's, owner_only never

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { questionnaireLanguage } from "../_shared/business/credit-questionnaire.ts";
import { startGuarantorDebt } from "../_shared/business/guarantor-debt.ts";

serveJson("consumer-guarantor-debt-start", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to continue" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await startGuarantorDebt(ctx.admin, ctx.user, bodyRes.body, questionnaireLanguage(bodyRes.body.lang));
  } catch (err) {
    return failWithRequestId("consumer-guarantor-debt-start", "Couldn't open the payment. Try again.", err);
  }
});
