// Supabase Edge Function — business-web-sign-loyalty-cards-contract
//
// MESITA-3589: the owner agrees to the Loyalty Cards Agreement (Notion Main
// §10: Loyalty Cards Agreement, Not signed · Signed). Independent of Stripe
// Connect (Pato, 2026-11-09: "REMEMBER THAT CONTRACT IS INDEPENDENT FROM
// STRIPE CONNECT"): nothing here reads or needs the place's Stripe account.
// The record keeps who agreed, when and to which version (v3,
// package-2026-12 since MESITA-5409, _shared/business/payments.ts).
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
// The record keeps the signer's id, email and role (owner | superadmin), the
// version, the sha256 of the exact text shown, the time, IP and user agent;
// it is append-only (SQL), so a signature is never edited.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, readContract, sha256Hex } from "../_shared/business/payments.ts";

serveJson("business-web-sign-loyalty-cards-contract", async (req) => {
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

  const existing = await readContract(admin, placeId);
  if (existing.signed) return json({ ok: true, outcome: "already_signed", contract: existing });

  // MESITA-3923: the place's Loyalty Cards currency is agreed here, and the
  // signature locks it (place_currency_open).
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const currency = String(placeRes.place?.currency ?? "MXN").toUpperCase();

  const signature = {
    currency,
    signed_by: user.id,
    signed_by_email: user.email ?? null,
    signer_role: access.role === "superadmin" ? "superadmin" : "owner",
    terms_version: LOYALTY_CARDS_TERMS_VERSION,
    text_sha256: await sha256Hex(LOYALTY_CARDS_TERMS_TEXT),
    ip: (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null,
    user_agent: (req.headers.get("user-agent") ?? "").slice(0, 400) || null,
  };

  if (existing.outdated) {
    // An older version is live: end it and sign this one in one statement,
    // the offer switches kept (MESITA-5134).
    const { error: resignErr } = await admin.rpc("loyalty_cards_contract_resign", {
      p_place_id: placeId,
      p_currency: signature.currency,
      p_signed_by: signature.signed_by,
      p_signed_by_email: signature.signed_by_email,
      p_signer_role: signature.signer_role,
      p_terms_version: signature.terms_version,
      p_text_sha256: signature.text_sha256,
      p_ip: signature.ip,
      p_user_agent: signature.user_agent,
    });
    if (resignErr && resignErr.code !== "23505") {
      return json({ ok: false, error: `loyalty_cards_contract_resign: ${resignErr.message}` }, 500);
    }
    console.log("[business-web-sign-loyalty-cards-contract]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: LOYALTY_CARDS_TERMS_VERSION, from: existing.terms_version }));
    return json({ ok: true, outcome: resignErr ? "already_signed" : "resigned", contract: await readContract(admin, placeId) });
  }

  const { error } = await admin.from("loyalty_cards_contracts").insert({ place_id: placeId, ...signature });
  // Two taps at once: the unique live-contract index lets one through.
  if (error && error.code !== "23505") {
    return json({ ok: false, error: `loyalty_cards_contracts: ${error.message}` }, 500);
  }
  console.log("[business-web-sign-loyalty-cards-contract]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: LOYALTY_CARDS_TERMS_VERSION }));
  return json({ ok: true, outcome: error ? "already_signed" : "signed", contract: await readContract(admin, placeId) });
});
