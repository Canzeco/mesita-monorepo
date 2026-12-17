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
// MESITA-7239 (Pato, 2026-12-17): the signature brings US$10,000 of credit for
// the place, at the ECB rate of the day the line opens. MESITA-7260: it opens
// once the place is signed AND its Stripe account charges, whichever comes
// last. bringIncludedLine is the one way to open it: this door calls it after
// the signature, and the Commerce page's read calls it when Stripe is ready
// (openWaitingLine). The database refuses it before both are true.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ownerOnly, type PlaceRole } from "./place-access.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readContract, readCurrentTerms, sha256Hex } from "./payments-terms.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";
import { paymentsLivemode, type ReadEnv } from "../integrations/stripe/stripe.ts";
import { type FxError, type FxRate, fxStore, usdRate } from "./fx.ts";
import { creditLineError, includeCreditLineRow } from "./credit-lines.ts";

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

type Deps = { env?: ReadEnv; rate?: (currency: string) => Promise<FxRate | FxError> };
type Signer = { by: string; by_email: string | null; ip: string | null; user_agent: string | null };
type Brought = { ok: true; replay: boolean } | { ok: false; code: string; fx?: FxError };

/** Opens the US$10,000 line of a signed place, or answers the one on record.
 *  Asked with no rate first: the database says whether anything else stops it,
 *  and the day's rate is read only when the rate is all that is missing. */
async function bringIncludedLine(admin: SupabaseClient, placeId: string, signer: Signer, deps: Deps): Promise<Brought> {
  const include = (fx: FxRate | null) => includeCreditLineRow(admin, { place_id: placeId, livemode: paymentsLivemode(deps.env), fx, ...signer });
  const line = await include(null);
  if (line.ok || line.code !== "bad_request") return line;
  const currency = await placeCurrency(admin, placeId);
  const fx = await (deps.rate ?? ((cur: string) => usdRate(fxStore(admin), cur)))(currency);
  if (!fx.ok) return { ok: false, code: fx.code, fx };
  return await include(fx);
}

/** MESITA-7260: the line of a place that signed before Stripe, opened when
 *  Stripe is ready. It is accepted by whoever signed, as their signature
 *  recorded it, never by whoever is reading the page. True when it opened. */
export async function openWaitingLine(admin: SupabaseClient, placeId: string, deps: Deps = {}): Promise<boolean> {
  const { data, error } = await admin.from("loyalty_cards_contracts").select(`signed_by, signed_by_email, ip, user_agent, ${OPEN_ACCOUNT}`)
    .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").is("ended_at", null).maybeSingle();
  if (error) throw new Error(`loyalty_cards_contracts: ${error.message}`);
  const row = data as { signed_by?: string | null; signed_by_email?: string | null; ip?: string | null; user_agent?: string | null } | null;
  if (!row?.signed_by) return false;
  const signer = { by: row.signed_by, by_email: row.signed_by_email ?? null, ip: row.ip ?? null, user_agent: row.user_agent ?? null };
  const line = await bringIncludedLine(admin, placeId, signer, deps);
  console.log("[included-line]", JSON.stringify({ place_id: placeId, outcome: line.ok ? (line.replay ? "replay" : "opened") : line.code }));
  return line.ok && !line.replay;
}

/** Signs (or re-signs an outdated) agreement for a place the caller manages. */
export async function signLoyaltyCardsContract(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; role: PlaceRole; headers: Headers },
  /** The env reader and the day's rate; parameters only so a test can answer them. */
  deps: Deps = {},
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
  const bring = () => bringIncludedLine(admin, placeId, { by: user.id, by_email: user.email ?? null, ip, user_agent }, deps);
  const log = (outcome: string, line: string, extra: Record<string, unknown> = {}) =>
    console.log("[business-loyalty-cards-contract-sign]", JSON.stringify({ place_id: placeId, user_id: user.id, terms_version: terms.version, outcome, line, ...extra, xff: headers.get("x-forwarded-for") }));

  if (existing.signed) {
    const line = await bring();
    if (!line.ok && line.fx) return creditLineError(line.fx.code, line.fx.error, line.fx.retry_after_s ? { retry_after_s: line.fx.retry_after_s } : {});
    if (!line.ok || !line.replay) log("already_signed", line.ok ? "included" : line.code);
    return json({ ok: true, outcome: "already_signed", contract: existing });
  }

  const currency = await placeCurrency(admin, placeId);
  /** The line, after the signature. A failure never undoes the signature: the
   *  next read of the Commerce page opens it, or signing again does. */
  const bringLine = async (): Promise<string> => {
    try {
      const line = await bring();
      return line.ok ? "included" : line.code;
    } catch (err) {
      console.error("[business-loyalty-cards-contract-sign]", err instanceof Error ? err.message : String(err));
      return "failed";
    }
  };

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
    log(outcome, await bringLine(), { from: existing.terms_version });
    return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
  }

  const { error } = await admin.from("loyalty_cards_contracts").insert({ place_id: placeId, ...signature });
  if (error?.message?.includes(NOT_THE_OWNER)) return ownerOnly();
  // Two taps at once: the unique live-contract index lets one through.
  if (error && error.code !== "23505") {
    return json({ ok: false, error: `loyalty_cards_contracts: ${error.message}` }, 500);
  }
  const outcome = error ? "already_signed" : "signed";
  log(outcome, await bringLine());
  return json({ ok: true, outcome, contract: await readContract(admin, placeId, terms) });
}
