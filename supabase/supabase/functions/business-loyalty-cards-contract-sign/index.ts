// Supabase Edge Function — business-loyalty-cards-contract-sign
//
// MESITA-3589: the owner agrees to the Loyalty Cards Agreement (Notion Core
// §10: Loyalty Cards Agreement, Not signed · Signed).
//
// MESITA-7260 (Pato, 2026-12-17): signing is the FIRST step and Stripe the
// second, so this door never asks for Stripe (it reverses MESITA-5577).
//
// MESITA-7239: the signature brings the place US$10,000 of credit, in its own
// currency at the ECB rate of the day the line opens. It opens here when
// Stripe already charges, else on the Payments page's first read after it
// does (place_credit_line_include refuses it before). A signature still
// without its line gets it when this is called again.
//
// The record keeps who agreed, when and to which version (the newest row of
// credit_account_terms).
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
// MESITA-7561 (Pato, 2026-12-20): the owner picks the place's currency in the
// terms. `currency` (MXN | USD | CAD, the Stripe Connect countries) is set on
// the place before the signature, which locks it; a currency already locked
// and different is refused, 409 currency_locked.
//
// Body: { place_id: uuid, currency?: "MXN" | "USD" | "CAD" }
// Response: { ok: true, contract: { signed, outdated, signed_at, terms_version }, outcome: signed|resigned|already_signed }
// Errors: 503 fx_unavailable | fx_stale (retry_after_s), only when already signed
//   and the line still waits for the day's rate
// The record keeps the signer's id, email and role (owner | superadmin), the
// version, the sha256 of the exact text shown, the time, IP and user agent;
// it is append-only (SQL), so a signature is never edited.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isTermsCurrency, signLoyaltyCardsContract, TERMS_CURRENCIES } from "../_shared/business/loyalty-cards-contract.ts";

serveJson("business-loyalty-cards-contract-sign", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const currency = bodyRes.body.currency;
  if (currency !== undefined && !isTermsCurrency(currency)) {
    return json({ ok: false, error: `currency must be one of ${TERMS_CURRENCIES.join(", ")}` }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);

  return await signLoyaltyCardsContract(admin, { placeId, user, role: access.role, headers: req.headers, currency });
});
