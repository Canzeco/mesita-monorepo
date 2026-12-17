// Supabase Edge Function — business-credit-line-request
//
// MESITA-5409: Business › Offers "Request a credit line". Sending signs it:
// the ECB rate of the day, its date and source and the local amount are
// frozen on the row (place_credit_lines, status pending) together with
// Mesita's fee range today and the terms version and sha256. Mesita approves
// or rejects it in Admin › Manage › Credit lines. Idempotent on request_id.
//
// Owner (or Mesita staff) only; the place's Stripe account must charge in
// this server's mode and its Credit Account must be signed at the current
// terms version, in that order (MESITA-5577: both read from the one
// onboarding state, _shared/business/onboarding-state.ts); US$1,000 · 10,000
// · 100,000 only, in order (MESITA-5686: a size opens once the place holds
// an approved catalog line of the size below, live or ended; legacy and
// manual lines open nothing); one pending request per place per mode.
//
// Body: { place_id, request_id: uuid, usd_cents, fx_date?: "YYYY-MM-DD",
//         terms_version, questionnaire: { <question key>: answer },
//         lang?: "en" | "es-MX" | "pt-BR" }
//   lang (MESITA-5955) is the console's language: a questionnaire refusal
//   reads in it; English when absent. The words stored with the answers
//   (labels, Yes/No, the sales range) are English whatever lang is, the ones
//   Mesita staff read in Admin (MESITA-5956). Answers are matched by key, never
//   by label, so a replay answers its stored line whatever its language.
//   terms_version (MESITA-5849) is the version of the terms text the box
//   showed. A new request naming another version, or none, answers
//   terms_changed with the current version and stores nothing, so a stored
//   line's terms_version is always the text the owner read.
//   fx_date is the rate date the box previewed; a different server rate date
//   answers rate_changed with the new rate so the box refreshes.
//   questionnaire (MESITA-5598) is the credit request questionnaire's answers,
//   one per question of _shared/business/credit-questionnaire.ts (the list
//   business-payments-get sends, its sales ranges in the place's currency).
//   They are stored on the row as asked and answered, frozen with the signed
//   terms. Required (MESITA-5651): a new request without them is
//   bad_questionnaire (field null, reason missing) and stores nothing. A
//   request_id this place already stored is compared with its stored row
//   first and answers it, whatever today's list asks; only a new request is
//   checked against the list.
//   MESITA-5766: a new request takes one of the place's monthly request
//   slots (app_limits credit_requests_per_place_month, Pato's number) after
//   every other guard and before the row is written; a replay takes none.
//   Past the number nothing is stored and the hit is logged in app_limit_hits.
// Response: { ok: true, replay, line: CreditLineView }
// Errors (code · HTTP): requests_closed 409 (the flag credit_requests is off,
//   MESITA-7239) · bad_request 400 · not_owner 403 · stripe_not_charging
//   409 · needs_contract 409 · amount_not_in_catalog 400 · size_locked 409
//   (needs_usd_cents, the size the place must hold first) · currency_unsupported 409 ·
//   pending_exists 409 (line_id) · fx_unavailable 503 (retry_after_s) ·
//   fx_stale 503 · rate_changed 409 (fx_rate, fx_date, local_cents) ·
//   terms_changed 409 (terms_version, the current one; retryable) ·
//   request_id_conflict 409 (line_id, usd_cents; another amount or other
//   answers) · bad_questionnaire 400 (field = the question's key, or null
//   when the request carries no answers or they are not an object; reason =
//   not_an_object | unknown_question | missing | wrong_type | empty |
//   too_long | out_of_range | not_an_option) · request_limit 429 (retry_at,
//   when a slot frees: the place used this month's requests)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { creditLineError } from "../_shared/business/credit-lines.ts";
import { parseCreditLineRequest } from "../_shared/business/credit-lines-parse.ts";
import { sendCreditLineRequest } from "../_shared/business/credit-line-send.ts";

serveJson("business-credit-line-request", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  const parsed = parseCreditLineRequest(bodyRes.body);
  if ("code" in parsed) return creditLineError(parsed.code, parsed.error, parsed.extra);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  // MESITA-7239: the Credit Account brings its own line; asking for more waits.
  if (!(await flagOn(admin, "credit_requests"))) return creditLineError("requests_closed", "Requests are closed right now");
  return await sendCreditLineRequest(admin, { placeId, user, isOwner: canManage(access.role) }, parsed);
});
