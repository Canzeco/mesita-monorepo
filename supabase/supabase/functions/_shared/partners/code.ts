// Partner codes (MESITA-5716; Genesis I1, I2, point 20): the check a checkout
// makes while the payer types a code. A partner shares one code; a place that
// pays Mesita with it gets PARTNER_DISCOUNT_PERCENT off, and the partner earns
// PARTNER_COMMISSION_PERCENT of what was actually paid. The two numbers live
// here and nowhere else.
//
// The check answers one of four words and writes nothing to any purchase:
//
//   ok         the code works: the code as stored and the discount percent
//   not_found  "This code doesn't exist": unknown, malformed, deactivated by
//              Pato or the partner, or its partner left the program
//   expired    "This code has expired": past expires_at
//   own_code   the payer is the code's partner, or the code's partner owns
//              the place being paid for (open question 11: no)
//
// Input is trimmed and upper-cased before it is read, so "mesa2026" checks as
// the stored "MESA2026". The answer never carries the partner's name, phone
// or account: only the word, the stored code and the percent.
//
// Two functions call it, one per caller word: consumer-partner-code-check
// (the add-a-place card and the Upgrade page) and business-partner-code-check
// (Business Console › Premier). Both go through answerPartnerCodeCheck, which
// takes a slot of the partner_code_checks_per_session limit (MESITA-5708) for
// the account before any lookup; a malformed string is answered without a
// lookup and without a slot.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { limitSubjectId, limitTake } from "../core/limits.ts";
import { isLiveManager } from "../business/place-access.ts";
import { isUuid } from "../places/place-id.ts";

/** What a valid code takes off what a place pays Mesita (I1). */
export const PARTNER_DISCOUNT_PERCENT = 10;
/** What the partner earns of the amount actually paid, after the discount (I1). */
export const PARTNER_COMMISSION_PERCENT = 30;

/** The stored shape: 4 to 15 capital letters and digits (partner_codes.code's check). */
export const PARTNER_CODE_RE = /^[A-Z0-9]{4,15}$/;

/** The typed string as it would be stored, or null when no code could have
 *  that shape. Pure. */
export function normalizePartnerCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return PARTNER_CODE_RE.test(code) ? code : null;
}

export type PartnerCodeRefusal = "not_found" | "expired" | "own_code";

/** The sentences the screens print, in the guest's language. */
export const PARTNER_CODE_SENTENCES: Record<PartnerCodeRefusal | "limit", { en: string; es: string }> = {
  not_found: { en: "This code doesn't exist", es: "Este código no existe" },
  expired: { en: "This code has expired", es: "Este código ya expiró" },
  own_code: { en: "You can't use your own code", es: "No puedes usar tu propio código" },
  limit: { en: "Too many codes tried. Try again later", es: "Demasiados códigos probados. Intenta más tarde" },
};

export type PartnerCodeCheck =
  | { status: "ok"; code: string; discountPercent: number }
  | { status: PartnerCodeRefusal };

type CodeRow = {
  code: string;
  expires_at: string;
  deactivated_at: string | null;
  partner: { consumer_id: string | null; deactivated_at: string | null } | null;
};

/** Checks a typed code for this payer (and the place being paid for, when
 *  there is one). Reads only; throws on a failed read. */
export async function checkPartnerCode(
  admin: SupabaseClient,
  input: { code: unknown; payerId: string; placeId?: string | null },
  now: number = Date.now(),
): Promise<PartnerCodeCheck> {
  const code = normalizePartnerCode(input.code);
  if (!code) return { status: "not_found" };

  const { data, error } = await admin
    .from("partner_codes")
    .select("code, expires_at, deactivated_at, partner:partners(consumer_id, deactivated_at)")
    .eq("code", code)
    .maybeSingle();
  if (error) throw new Error(`partner_codes: ${error.message}`);
  const row = data as CodeRow | null;
  if (!row || row.deactivated_at || !row.partner || row.partner.deactivated_at) return { status: "not_found" };

  const expires = Date.parse(row.expires_at);
  if (!Number.isFinite(expires) || expires <= now) return { status: "expired" };

  const partnerAccount = row.partner.consumer_id;
  if (partnerAccount && partnerAccount === input.payerId) return { status: "own_code" };
  if (partnerAccount && input.placeId) {
    const { data: owners, error: ownerErr } = await admin
      .from("place_members")
      .select("revoked_at, expires_at")
      .eq("place_id", input.placeId)
      .eq("consumer_id", partnerAccount)
      .eq("role", "owner")
      .is("revoked_at", null);
    if (ownerErr) throw new Error(`place_members: ${ownerErr.message}`);
    const rows = (owners ?? []) as Array<{ revoked_at: string | null; expires_at: string }>;
    if (rows.some((m) => isLiveManager(m, now))) return { status: "own_code" };
  }

  return { status: "ok", code: row.code, discountPercent: PARTNER_DISCOUNT_PERCENT };
}

/** The whole reply of both check functions, after their door: the body, the
 *  limit, the check. Body: { code: string, place_id?: uuid }.
 *
 *  200 { ok: true, code: "ok", partner_code, discount_percent }
 *  200 { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } }
 *  429 { ok: false, code: "limit", retry_at, error, message: { en, es } }
 *  400 { ok: false, code: "invalid", error } */
export async function answerPartnerCodeCheck(
  admin: SupabaseClient,
  user: AuthedUser,
  body: Record<string, unknown>,
  fnName: string,
): Promise<Response> {
  const { code: raw, place_id: placeId } = body;
  if (typeof raw !== "string") return json({ ok: false, code: "invalid", error: "code must be a string" }, 400);
  if (placeId !== undefined && placeId !== null && !isUuid(placeId)) {
    return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  }
  if (!normalizePartnerCode(raw)) return refusal("not_found");

  const take = await limitTake(admin, "partner_code_checks_per_session", limitSubjectId(user.id));
  if (take.status === "failed") return json({ ok: false, error: take.error }, 500);
  if (take.status === "refused") {
    console.warn(`[${fnName}] limit partner_code_checks_per_session hit by account ${user.id}`);
    const { en, es } = PARTNER_CODE_SENTENCES.limit;
    return json({ ok: false, code: "limit", retry_at: take.retryAt, error: en, message: { en, es } }, 429);
  }

  let result: PartnerCodeCheck;
  try {
    result = await checkPartnerCode(admin, { code: raw, payerId: user.id, placeId: (placeId as string | null) ?? null });
  } catch (err) {
    console.error(`[${fnName}] ${err instanceof Error ? err.message : String(err)}`);
    return json({ ok: false, error: "The code could not be checked" }, 500);
  }
  if (result.status !== "ok") return refusal(result.status);
  return json({ ok: true, code: "ok", partner_code: result.code, discount_percent: result.discountPercent });
}

function refusal(word: PartnerCodeRefusal): Response {
  const { en, es } = PARTNER_CODE_SENTENCES[word];
  return json({ ok: false, code: word, error: en, message: { en, es } });
}
