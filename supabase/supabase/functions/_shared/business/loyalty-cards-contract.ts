// Signing the credits agreement (business-web-sign-loyalty-cards-contract,
// MESITA-3589 / MESITA-5134; moved from its index.ts, MESITA-5448). The one
// writer of loyalty_cards_contracts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import type { PlaceRole } from "./place-access.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, readContract, sha256Hex } from "./payments.ts";

/** Signs (or re-signs an outdated) agreement for a place the caller manages. */
export async function signLoyaltyCardsContract(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; role: PlaceRole; headers: Headers },
): Promise<Response> {
  const { placeId, user, role, headers } = ctx;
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
    signer_role: role === "superadmin" ? "superadmin" : "owner",
    terms_version: LOYALTY_CARDS_TERMS_VERSION,
    text_sha256: await sha256Hex(LOYALTY_CARDS_TERMS_TEXT),
    ip: (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null,
    user_agent: (headers.get("user-agent") ?? "").slice(0, 400) || null,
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
}
