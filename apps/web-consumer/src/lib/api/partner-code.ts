// A PARTNER CODE AT THE TWO CHECKOUTS (MESITA-5761; Genesis I2, point 20).
// The add-a-place card and the Upgrade page take an optional partner code.
// Two calls carry it:
//
//   consumer-partner-get          answers 404 `not_available` while
//                                 `genesis_partners` is off: the field shows
//                                 only when this read answers (partnerCodesOn).
//   consumer-partner-code-check   the typed code, checked while it is typed
//                                 (MESITA-5716): ok with the discount percent,
//                                 or not_found · expired · own_code · limit
//                                 with the sentence in English and Spanish.
//
// The starts check the code again and price the payment (MESITA-5752); the
// screen only shows what the check answered. The discounted total on screen
// applies the check's percent with the server's one rounding (half up to the
// cent, _shared/partners/code.ts partnerDiscountCents), so the button reads
// what Stripe will charge.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";

export const PARTNER_GET = "consumer-partner-get";
export const PARTNER_CODE_CHECK = "consumer-partner-code-check";

/** A sentence the partner functions send in both languages. */
export type PartnerSentence = { en: string; es: string };

/** Why a typed code was refused, in the check's words. */
export type PartnerCodeRefusal = "not_found" | "expired" | "own_code" | "limit";

/** The check's answer for one typed code. `error`: the check could not run
 *  (network, 500); the code is neither good nor bad yet. */
export type PartnerCodeAnswer =
  | { status: "ok"; code: string; discountPercent: number }
  | { status: PartnerCodeRefusal; message: PartnerSentence | null }
  | { status: "error" };

const REFUSALS: ReadonlySet<string> = new Set(["not_found", "expired", "own_code", "limit"]);

/** The sentence a partner refusal carries, when it carries one. */
export function partnerSentenceOf(body: Record<string, unknown> | null | undefined): PartnerSentence | null {
  const m = body?.message;
  if (m && typeof m === "object") {
    const { en, es } = m as Record<string, unknown>;
    if (typeof en === "string" && typeof es === "string") return { en, es };
  }
  return null;
}

/** A start's refusal that refused the partner code (the start's own check,
 *  MESITA-5752): the word and its sentence, else null. The Upgrade starts
 *  call the code's not-found `code_not_found` (MESITA-5893), read here as
 *  the check's `not_found`; a start's other `not_found` (the place is not
 *  on Mesita) carries no sentence, so it is never read as a code refusal. */
export function partnerStartRefusal(
  code: string | null | undefined,
  message: PartnerSentence | null | undefined,
): { status: PartnerCodeRefusal; message: PartnerSentence } | null {
  const word = code === "code_not_found" ? "not_found" : code;
  if (!word || !REFUSALS.has(word) || !message) return null;
  return { status: word as PartnerCodeRefusal, message };
}

/** partnerStartRefusal for a start that threw (the Upgrade page's). */
export function partnerRefusalOf(err: unknown): { status: PartnerCodeRefusal; message: PartnerSentence } | null {
  if (!(err instanceof EFError)) return null;
  return partnerStartRefusal(err.code, partnerSentenceOf(err.body));
}

/** Are partner codes on? Only an answer from consumer-partner-get says yes;
 *  `not_available` (the flag off), a signed-out visitor or any failure is
 *  no, so the field never shows when the starts would ignore the code. */
export async function apiPartnerCodesOn(client: SupabaseClient): Promise<boolean> {
  try {
    await invokeEF(client, PARTNER_GET, {});
    return true;
  } catch {
    return false;
  }
}

/** The typed code as the server stores it: trimmed, capitals. */
export function normalizeTypedCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/** consumer-partner-code-check for one typed code. `placeId`: the place
 *  being paid for, when it exists (the Upgrade page), so the server can
 *  refuse an owner's own partner code. Never throws. */
export async function apiPartnerCodeCheck(
  client: SupabaseClient,
  input: { code: string; placeId?: string | null },
): Promise<PartnerCodeAnswer> {
  try {
    const res = await invokeEF<{ partner_code?: unknown; discount_percent?: unknown }>(
      client,
      PARTNER_CODE_CHECK,
      { code: normalizeTypedCode(input.code), ...(input.placeId ? { place_id: input.placeId } : {}) },
    );
    const pct = res.discount_percent;
    if (
      typeof res.partner_code !== "string" ||
      typeof pct !== "number" ||
      !Number.isInteger(pct) ||
      pct <= 0 ||
      pct >= 100
    ) {
      return { status: "error" };
    }
    return { status: "ok", code: res.partner_code, discountPercent: pct };
  } catch (err) {
    if (err instanceof EFError && err.code && REFUSALS.has(err.code)) {
      return { status: err.code as PartnerCodeRefusal, message: partnerSentenceOf(err.body) };
    }
    return { status: "error" };
  }
}

/** What a payment listed at `listCents` charges with the check's percent:
 *  the list minus the percent rounded half up to the cent, the server's one
 *  rounding (_shared/partners/code.ts). US$109 at 10 → US$98.10. Pure. */
export function partnerChargeCents(listCents: number, discountPercent: number): number {
  if (!Number.isSafeInteger(listCents) || listCents <= 0) return listCents;
  if (!Number.isInteger(discountPercent) || discountPercent <= 0 || discountPercent >= 100) return listCents;
  return listCents - Math.floor((listCents * discountPercent + 50) / 100);
}
