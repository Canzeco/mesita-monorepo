// Supabase Edge Function — business-loyalty-cards-contract-sign
//
// MESITA-3589: the owner agrees to the Loyalty Cards Agreement (Notion Core
// §10: Loyalty Cards Agreement, Not signed · Signed).
//
// MESITA-5577 (Genesis A1, Pato 2026-12-04): Stripe comes first. A new
// signature is refused (409 needs_stripe) until the place's Stripe account
// charges in the payments livemode. This reverses the 2026-11-09 rule ("the
// contract is independent of Stripe Connect") for new signatures only: a
// signature already stored stays valid whatever Stripe says, and signing it
// again answers already_signed.
//
// The record keeps who agreed, when and to which version (v3,
// package-2026-12, _shared/business/payments-terms.ts).
// Signing never turns Loyalty Cards on: that is the owner's next switch.
//
// MESITA-5134, THE CREDITS AGREEMENT v2 (terms_version package-2026-11): a
// place whose live agreement is an older version re-signs through ONE
// SECURITY DEFINER call, loyalty_cards_contract_resign, which ends the old
// row and inserts the new one in one statement and keeps the place's offer
// switches as they were (ending a row alone switches offers off,
// loyalty_cards_contracts_end). outcome: resigned.
//
// The place's owner (or Mesita staff on the owner's behalf) only.
//
// Body: { place_id: uuid }
// Response: { ok: true, contract: { signed, outdated, signed_at, terms_version }, outcome: signed|resigned|already_signed }
// Errors: 409 { ok: false, code: "needs_stripe", error } — Stripe does not charge yet
// The record keeps the signer's id, email and role (owner | superadmin), the
// version, the sha256 of the exact text shown, the time, IP and user agent;
// it is append-only (SQL), so a signature is never edited.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { signLoyaltyCardsContract } from "../_shared/business/loyalty-cards-contract.ts";

serveJson("business-loyalty-cards-contract-sign", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);

  return await signLoyaltyCardsContract(admin, { placeId, user, role: access.role, headers: req.headers });
});
