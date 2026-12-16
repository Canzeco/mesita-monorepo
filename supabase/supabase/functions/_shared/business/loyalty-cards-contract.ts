// Signing the credits agreement (business-loyalty-cards-contract-sign,
// MESITA-3589 / MESITA-5134; moved from its index.ts, MESITA-5448). The one
// writer of loyalty_cards_contracts.
//
// MESITA-5577 (Genesis A1, Pato 2026-12-04): Stripe comes first. A new
// signature (a first one, or the re-sign of an outdated one) is refused with
// needs_stripe until the place's Stripe account charges in the payments
// livemode, read from the one onboarding state (onboarding-state.ts). This
// reverses "the contract is independent of Stripe" (2026-11-09) for new
// signatures only: a signature already stored is never read against Stripe,
// so it stays valid and answers already_signed as before.
//
// MESITA-5633: the Stripe step is read fresh. The stored account row is a
// snapshot only business-payments-get refreshes, so an owner signing right
// after Stripe onboarding was told to connect Stripe. The reader now asks
// Stripe before it answers "no" (onboarding-state.ts, Fresh), and signing
// reads that one step only.
//
// MESITA-5709: the text signed is the current stored version
// (credit_account_terms, readCurrentTerms), read once per call: the version
// and the sha256 stored with the signature are that row's, and the
// already-signed check runs against the same row. A version published while
// a signature is in flight leaves this one at the version it read; the place
// then reads outdated and is asked to sign the new one.

//
// MESITA-7108: a signature is its owner's. After a handover the live one is
// the former owner's (readContract `new_owner`): the new owner signs through
// the same resign call, which ends the old row and keeps it as the record. The
// database refuses a signature by anyone who just lost the seat.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ownerOnly, type PlaceRole } from "./place-access.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readContract, readCurrentTerms, sha256Hex } from "./payments-terms.ts";
import { NEEDS_STRIPE } from "./payment-offers.ts";
import { type OnboardingRead, readOnboardingState } from "./onboarding-state.ts";

/** MESITA-6171: the signer's address for the legal record. The first
 *  X-Forwarded-For entry is whatever the client sent, so it is never the
 *  record: the platform's own header comes first (cf-connecting-ip,
 *  x-real-ip), else the rightmost hop, the one the platform's proxy added. */
export function signerIp(headers: Headers): string | null {
  const own = (headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "").trim();
  if (own) return own;
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.length > 0 ? hops[hops.length - 1] : null;
}

/** The database's refusal of a signer who is not the owner any more. */
const NOT_THE_OWNER = "not_the_owner";

/** Signs (or re-signs an outdated) agreement for a place the caller manages. */
export async function signLoyaltyCardsContract(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; role: PlaceRole; headers: Headers },
  /** The env reader and the Stripe caller; parameters only so a test can answer them. */
  deps: Pick<OnboardingRead, "env" | "stripe"> = {},
): Promise<Response> {
  const { placeId, user, role, headers } = ctx;
  const terms = await readCurrentTerms(admin);
  // The table checks sha256 against the text; a mismatch here means the row
  // read is not the row stored, so nothing is signed.
  if (await sha256Hex(terms.text) !== terms.sha256) {
    return json({ ok: false, error: `credit_account_terms: ${terms.version} does not match its sha256` }, 500);
  }
  const existing = await readContract(admin, placeId, terms);
  if (existing.signed) return json({ ok: true, outcome: "already_signed", contract: existing });

  // MESITA-5577: no new signature before Stripe charges. An unknown (failed
  // read) is a 500, never a false "Connect Stripe first" and never a signature.
  const { stripe_ready } = await readOnboardingState(admin, placeId, { ...deps, steps: ["stripe_ready"], fresh: true });
  if (stripe_ready === null) return json({ ok: false, error: "Couldn't read the place's Stripe account" }, 500);
  if (!stripe_ready) {
    return json({ ...NEEDS_STRIPE, error: "Connect Stripe first: the Credit Account is signed once your Stripe account takes cards." }, 409);
  }

  // MESITA-3923: the place's Loyalty Cards currency is agreed here, and the
  // signature locks it (place_currency_open).
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  // MESITA-6213: money tables hold lower case; places.currency is upper.
  const currency = String(placeRes.place?.currency ?? "MXN").toLowerCase();

  const signature = {
    currency,
    signed_by: user.id,
    signed_by_email: user.email ?? null,
    signer_role: role === "superadmin" ? "superadmin" : "owner",
    terms_version: terms.version,
    text_sha256: terms.sha256,
    ip: signerIp(headers),
    user_agent: (headers.get("user-agent") ?? "").slice(0, 400) || null,
  };

  if (existing.outdated || existing.new_owner) {
    // An older version, or a former owner's signature, is live: end it and sign this one in one statement,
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
    if (resignErr?.message?.includes(NOT_THE_OWNER)) return ownerOnly();
    if (resignErr && resignErr.code !== "23505") {
      return json({ ok: false, error: `loyalty_cards_contract_resign: ${resignErr.message}` }, 500);
    }
    const outcome = resignErr ? "already_signed" : "resigned";
    console.log("[business-loyalty-cards-contract-sign]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: terms.version, from: existing.terms_version, outcome, xff: headers.get("x-forwarded-for") }));
    return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
  }

  const { error } = await admin.from("loyalty_cards_contracts").insert({ place_id: placeId, ...signature });
  if (error?.message?.includes(NOT_THE_OWNER)) return ownerOnly();
  // Two taps at once: the unique live-contract index lets one through.
  if (error && error.code !== "23505") {
    return json({ ok: false, error: `loyalty_cards_contracts: ${error.message}` }, 500);
  }
  const outcome = error ? "already_signed" : "signed";
  console.log("[business-loyalty-cards-contract-sign]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: terms.version, outcome, xff: headers.get("x-forwarded-for") }));
  return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
}
