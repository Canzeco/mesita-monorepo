// The guarantor of a place's Commerce account (MESITA-7125): the person who
// answers for what the company owes. The rule and every write are in the
// database (20270202700000_commerce_guarantors.sql); this holds the link's key
// and the words.
//
//   createGuarantorLink  the owner makes the link, or replaces it
//                        (business-guarantor-link-create)
//   readGuarantorLink    what the link shows, before sign-in
//                        (consumer-guarantor-link-get)
//   signAsGuarantor      the signature (consumer-guarantor-sign)
//
// Mesita sends the link to nobody: the owner shares it. Its key is 32 random
// bytes, so it cannot be guessed; only its SHA-256 is stored, so the owner
// sees a link once and makes another when it is lost.
//
// Nothing asks for a guarantor until a stored text says so
// (credit_account_terms.requires_guarantor).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { newLinkToken } from "../core/link-token.ts";
import { COMMERCE_ENDED } from "./commerce-accounts.ts";
import { signerIp } from "./loyalty-cards-contract.ts";
import { sha256Hex } from "./payments-terms.ts";

/** The guest web opens the link in the Mesita app, where the person signs. */
export const GUARANTOR_LINK = "https://mesita.ai/guarantor/";
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;
export const isGuarantorKey = (v: unknown): v is string => typeof v === "string" && KEY_SHAPE.test(v);

/** The guarantor as the owner reads them: never their phone, email or address. */
export type GuarantorState = {
  required: boolean;
  state: "not_required" | "needs_contract" | "none" | "invited" | "signed";
  invited_at: string | null;
  signed_at: string | null;
  legal_name: string | null;
  /** The owner signed and the guarantor has not: no credit sells. */
  blocks_sales: boolean;
};

const REFUSALS: Record<string, [number, string]> = {
  bad_request: [400, "That link is not complete"],
  not_owner: [403, "Only the place's owner can do this"],
  not_required: [409, "This Credit Account does not ask for a guarantor"],
  needs_contract: [409, "Sign the Credit Account first"],
  already_signed: [409, "A guarantor already signed"],
  gone: [404, "This link no longer works. Ask the owner for a new one"],
  bad_name: [400, "Write your full legal name"],
  bad_email: [400, "That email doesn't look right"],
  terms_changed: [409, "The text changed. Open the link again to read it"],
  needs_phone: [409, "Add your phone to your Mesita account first"],
};

function refusal(code: unknown): Response {
  if (code === COMMERCE_ENDED.code) return json(COMMERCE_ENDED, 409);
  const hit = typeof code === "string" ? REFUSALS[code] : undefined;
  if (!hit) throw new Error(`guarantor: unknown answer ${String(code)}`);
  return noStore(json({ ok: false, code, error: hit[1] }, hit[0]));
}

/** The answer changes when someone signs: never cache it. */
function noStore(res: Response): Response {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function guarantorState(raw: unknown): GuarantorState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    required: r.required === true,
    state: (text(r.state) ?? "not_required") as GuarantorState["state"],
    invited_at: text(r.invited_at),
    signed_at: text(r.signed_at),
    legal_name: text(r.legal_name),
    blocks_sales: r.blocks_sales === true,
  };
}

export async function readGuarantorState(admin: SupabaseClient, placeId: string): Promise<GuarantorState> {
  const { data, error } = await admin.rpc("commerce_guarantor_state", { p_place_id: placeId });
  if (error) throw new Error(`commerce_guarantor_state: ${error.message}`);
  return guarantorState(data);
}

/** The owner's link, shown once. The database refuses anyone but the owner. */
export async function createGuarantorLink(
  admin: SupabaseClient,
  input: { placeId: string; user: AuthedUser; name: string | null },
): Promise<Response> {
  const key = newLinkToken();
  const { data, error } = await admin.rpc("commerce_guarantor_invite", {
    p_place_id: input.placeId,
    p_by: input.user.id,
    p_by_name: input.name,
    p_token_hash: await sha256Hex(key),
  });
  if (error) throw new Error(`commerce_guarantor_invite: ${error.message}`);
  const res = (data ?? {}) as { ok?: boolean; code?: string; guarantor?: unknown };
  if (!res.ok) return refusal(res.code);
  console.log("[business-guarantor-link-create]", JSON.stringify({ place_id: input.placeId, by: input.user.id }));
  return noStore(json({ ok: true, url: `${GUARANTOR_LINK}${key}`, guarantor: guarantorState(res.guarantor) }));
}

/** Who asks, for which place, and the text; 404 gone for a link that was
 *  replaced, never existed, or whose owner's signature no longer stands. */
export async function readGuarantorLink(admin: SupabaseClient, key: string): Promise<Response> {
  const { data, error } = await admin.rpc("commerce_guarantor_link", { p_token_hash: await sha256Hex(key) });
  if (error) throw new Error(`commerce_guarantor_link: ${error.message}`);
  return data ? noStore(json({ ok: true, link: data })) : refusal("gone");
}

/** The signature: the person signed in, their typed name, the version shown. */
export async function signAsGuarantor(
  admin: SupabaseClient,
  input: { key: string; userId: string; legalName: string; email: string | null; termsVersion: string; headers: Headers },
): Promise<Response> {
  const { data, error } = await admin.rpc("commerce_guarantor_sign", {
    p_token_hash: await sha256Hex(input.key),
    p_consumer_id: input.userId,
    p_legal_name: input.legalName,
    p_email: input.email,
    p_terms_version: input.termsVersion,
    p_ip: signerIp(input.headers),
    p_user_agent: (input.headers.get("user-agent") ?? "").slice(0, 400) || null,
  });
  if (error) throw new Error(`commerce_guarantor_sign: ${error.message}`);
  const res = (data ?? {}) as { ok?: boolean; code?: string; replay?: boolean; signed_at?: string };
  if (!res.ok) return refusal(res.code);
  console.log("[consumer-guarantor-sign]", JSON.stringify({ by: input.userId, replay: res.replay === true }));
  return noStore(json({ ok: true, replay: res.replay === true, signed_at: res.signed_at }));
}
