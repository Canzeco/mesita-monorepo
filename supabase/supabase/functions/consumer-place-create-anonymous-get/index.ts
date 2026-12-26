// Supabase Edge Function — consumer-place-create-anonymous-get
//
// MESITA-6612: the guest web's Add a place with no sign-in — its pricing and
// its return screen (consumer-place-create-anonymous-start opens the
// Checkout).
//   {}                       → { ok, paid, price_cents, currency: "usd",
//                                no_refund: { en, es } } (+ options, mode,
//                                partner_codes as consumer-place-create-get):
//                                the same read, Admin › Pricing's price; no
//                                add flow is written. approx_pesos_per_usd
//                                (number | null, MESITA-7534) is for the box's
//                                "≈ MX$" only; the charge is always dollars.
//   { partner_code, list_cents? } → a referral code checked while the
//                              visitor types it (MESITA-6759): the answer of
//                              consumer-partner-code-check (prices with the
//                              code, or the refusal's sentence). One slot of
//                              partner_code_checks_per_session by a keyed
//                              hash of the address; no address is refused.
//   { row_id }               → that anonymous row, advanced first: open →
//                              paid when Stripe says paid, paid → creating
//                              with the create run past the answer
//   { row_id, cancel: true } → Checkout's cancel return: the session and the
//                              row expire (or the row moves to paid if
//                              Stripe completed it)
// Row answer: { ok, status, amount_cents, currency: "usd", name,
//   place: { id, slug } | null }. Only a row the anonymous door opened is
// read: one marked `anonymous` (MESITA-6630, set only by
// consumer-place-create-anonymous-start) with consumer_id null. consumer_id is
// ON DELETE SET NULL, so a deleted guest's row is null too but unmarked. A
// guest's own row, a deleted guest's, a row opened before the mark existed,
// or none is 404 `not_found`; no Stripe read decides it. The row id (a random
// uuid, only in the Checkout's return address) is the capability.
//
// verify_jwt = true (the publishable key's JWT); no session is read.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { boostStripeKey } from "../_shared/integrations/stripe/stripe.ts";
import { approxPesosPerUsd, placeCreatePricing } from "../_shared/places/place-create-checkout.ts";
import { callerLimitSubject } from "../_shared/core/limits.ts";
import { answerPartnerCodeCheck } from "../_shared/partners/code.ts";
import { NOT_FOUND, pollPlaceCreateRow } from "../_shared/places/place-create-poll.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../_shared/places/place-create-store.ts";
import { openedAnonymously } from "../_shared/places/place-create-session.ts";

serveJson("consumer-place-create-anonymous-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.partner_code !== undefined && body.partner_code !== null) {
    const address = await callerLimitSubject(req, ctx.env, null);
    if (!address) return json({ ok: false, code: "address_unknown", error: "The code could not be checked" }, 400);
    return await answerPartnerCodeCheck(admin, { address }, { code: body.partner_code, list_cents: body.list_cents }, "consumer-place-create-anonymous-get");
  }
  if (body.row_id === undefined || body.row_id === null) {
    const [pricing, pesos] = await Promise.all([placeCreatePricing(admin), approxPesosPerUsd(admin)]);
    return json({ ...pricing, approx_pesos_per_usd: pesos });
  }
  if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);

  const db = supabasePlaceCreateDb(admin);
  const places = supabasePlaceDeps(admin);
  const row = await db.get(body.row_id);
  // Only a row the anonymous door opened (its mark): a guest's own row, or a
  // deleted guest's (consumer_id SET NULL, unmarked), answers exactly like none.
  if (!row || !openedAnonymously(row)) return json(NOT_FOUND, 404);
  // This door alone answers 404 with no Stripe key; the signed ones answer the row.
  if (!boostStripeKey()) return json(NOT_FOUND, 404);
  return await pollPlaceCreateRow(db, places, row, { cancel: body.cancel === true });
});
