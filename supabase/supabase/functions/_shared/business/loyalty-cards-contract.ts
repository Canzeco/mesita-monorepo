// Signing the credits agreement (business-loyalty-cards-contract-sign,
// MESITA-3589 / MESITA-5134; moved from its index.ts, MESITA-5448). The one
// writer of loyalty_cards_contracts.
//
// MESITA-7260 (Pato, 2026-12-17): the signature comes first and Stripe after,
// so signing never reads Stripe (this reverses MESITA-5577 and MESITA-5633).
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
//
// MESITA-7407: the signature brings no amount. The owner requests a balance
// limit apart (credit-line-request.ts), before or after connecting Stripe.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ownerOnly, type PlaceRole } from "./place-access.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readContract, readCurrentTerms, sha256Hex } from "./payments-terms.ts";
import { writePlace } from "../places/place-doc.ts";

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

/** MESITA-3923: the place's Loyalty Cards currency is agreed at the signature,
 *  which locks it (place_currency_open). */
async function placeCurrency(admin: SupabaseClient, placeId: string): Promise<string> {
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) throw new Error(placeRes.error);
  // MESITA-6213: money tables hold lower case; places.currency is upper.
  return String(placeRes.place?.currency ?? "MXN").toLowerCase();
}

/** MESITA-7561: the currencies the owner may pick in the terms, one per
 *  Stripe Connect country (CONNECT_COUNTRIES: MX, US, CA). */
export const TERMS_CURRENCIES = ["MXN", "USD", "CAD"] as const;
export type TermsCurrency = (typeof TERMS_CURRENCIES)[number];
export const isTermsCurrency = (v: unknown): v is TermsCurrency => typeof v === "string" && (TERMS_CURRENCIES as readonly string[]).includes(v);

/** MESITA-7561: the owner's pick, set on the place before the signature locks
 *  it. The same currency is a no-op; another one is set only while
 *  place_currency_open, else `currency_locked`. */
async function pickCurrency(admin: SupabaseClient, placeId: string, picked: TermsCurrency): Promise<Response | null> {
  const current = (await placeCurrency(admin, placeId)).toUpperCase();
  if (current === picked) return null;
  const { data: open, error: openErr } = await admin.rpc("place_currency_open", { p_place_id: placeId });
  if (openErr) return json({ ok: false, error: `place_currency_open: ${openErr.message}` }, 500);
  if (open !== true) {
    return json({ ok: false, code: "currency_locked", error: "This place's currency is already fixed and can't be changed.", currency: current }, 409);
  }
  // Through the place door, the one writer of places.
  const write = await writePlace(admin, { mode: "update", id: placeId, patch: { currency: picked }, select: "id", selectMode: "maybeSingle" });
  if (!write.ok) return json({ ok: false, error: `places.currency: ${write.error}` }, 500);
  return null;
}

/** Signs (or re-signs an outdated) agreement for a place the caller manages. */
export async function signLoyaltyCardsContract(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; role: PlaceRole; headers: Headers; currency?: TermsCurrency },
): Promise<Response> {
  const { placeId, user, role, headers } = ctx;
  const terms = await readCurrentTerms(admin);
  // The table checks sha256 against the text; a mismatch here means the row
  // read is not the row stored, so nothing is signed.
  if (await sha256Hex(terms.text) !== terms.sha256) {
    return json({ ok: false, error: `credit_account_terms: ${terms.version} does not match its sha256` }, 500);
  }
  const existing = await readContract(admin, placeId, terms);

  const ip = signerIp(headers);
  const user_agent = (headers.get("user-agent") ?? "").slice(0, 400) || null;
  const log = (outcome: string, extra: Record<string, unknown> = {}) =>
    console.log("[business-loyalty-cards-contract-sign]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: terms.version, outcome, ...extra, xff: headers.get("x-forwarded-for") }));

  if (existing.signed) return json({ ok: true, outcome: "already_signed", contract: existing });
  if (ctx.currency) {
    const refused = await pickCurrency(admin, placeId, ctx.currency);
    if (refused) return refused;
  }

  const currency = await placeCurrency(admin, placeId);
  const signature = {
    currency,
    signed_by: user.id,
    signed_by_email: user.email ?? null,
    signer_role: role === "superadmin" ? "superadmin" : "owner",
    terms_version: terms.version,
    text_sha256: terms.sha256,
    ip,
    user_agent,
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
    log(outcome, { from: existing.terms_version });
    return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
  }

  const { error } = await admin.from("loyalty_cards_contracts").insert({ place_id: placeId, ...signature });
  if (error?.message?.includes(NOT_THE_OWNER)) return ownerOnly();
  // Two taps at once: the unique live-contract index lets one through.
  if (error && error.code !== "23505") {
    return json({ ok: false, error: `loyalty_cards_contracts: ${error.message}` }, 500);
  }
  const outcome = error ? "already_signed" : "signed";
  log(outcome);
  return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
}
