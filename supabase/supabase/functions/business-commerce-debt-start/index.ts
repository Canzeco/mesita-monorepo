// Supabase Edge Function — business-commerce-debt-start
//
// MESITA-7128: the place's owner pays what its ended Commerce account owes.
// Opens one Stripe Checkout on Mesita's own account, in the account's
// currency, for the whole debt plus the card fee. Dark behind the
// `commerce_terminate` flag. Nothing is paid here: Stripe's webhook,
// cron-wallet-settle and the next read of Commerce write what Stripe says.
//
// Body:     { place_id, commerce_account_id, return_url, lang?: "en" | "es-MX" | "pt-BR" }
//           (return_url: a Mesita address; lang: the Checkout's line names)
// Response: { ok: true, url, resumed, payment_id, debt_cents, fee_cents,
//             late_cents, total_cents, currency }
//           resumed: the same person's open Checkout for the same debt.
// Errors:   not_available 404 (the flag) · bad_request, return_url_invalid 400 ·
//           owner_only 403 · no_account 404 · not_ended, other_mode,
//           already_paid, payment_in_review, in_progress, fee_not_set,
//           below_minimum, above_maximum 409 · fx_unavailable,
//           stripe_unavailable 503 · checkout_failed 502
// Auth:     the caller's live owner seat at this place. An editor and Mesita
//           staff without the seat are refused.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { ownsPlace, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { debtRefusal, startDebtCheckout } from "../_shared/business/commerce-debt.ts";
import { TERMINATE_OFF, terminateOn } from "../_shared/business/commerce-terminate.ts";
import { questionnaireLanguage } from "../_shared/business/credit-questionnaire.ts";

serveJson("business-commerce-debt-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, commerce_account_id: accountId, return_url: returnUrl, lang } = bodyRes.body;
  if (!isUuid(placeId)) return debtRefusal("bad_request");
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    if (!(await ownsPlace(admin, user.id, placeId))) return debtRefusal("owner_only");
    return await startDebtCheckout(
      admin,
      { placeId, accountId, returnUrl, lang: questionnaireLanguage(lang) },
      { paidBy: "owner", payerId: user.id, email: user.email ?? null },
      "business-commerce-debt-start",
    );
  } catch (err) {
    return failWithRequestId("business-commerce-debt-start", "Couldn't open the payment. Try again.", err);
  }
});
