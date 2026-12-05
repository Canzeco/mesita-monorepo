// A PARTNER CODE AT THE TWO CHECKOUTS (MESITA-5761; Genesis I2, point 20).
// The add-a-place card and the Upgrade page take an optional partner code.
// One function carries it, consumer-partner-code-check (MESITA-5716):
//
//   { probe: true }   whether partner codes are on: one flag read on the
//                     server, no limit slot, no Stripe call (MESITA-5894);
//                     404 `not_available` while `genesis_partners` is off,
//                     and the field shows only when it answers.
//   { code, list_cents }
//                     the typed code, checked while it is typed: ok with the
//                     discount percent and, for each list amount the screen
//                     shows, what Stripe will charge; or not_found · expired
//                     · own_code · limit (with retry_at) and the sentence in
//                     English and Spanish.
//
// The starts check the code again and price the payment (MESITA-5752). The
// discounted total on screen is the server's own charge for that amount
// (MESITA-5894): the screen keeps no copy of the rounding. A start that
// finds codes turned off meanwhile refuses with `partner_codes_off`, so the
// button never shows a total Checkout would not charge.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";

export const PARTNER_CODE_CHECK = "consumer-partner-code-check";

/** A sentence the partner functions send in both languages. */
export type PartnerSentence = { en: string; es: string };

/** Why a typed code was refused, in the check's words; `partner_codes_off`
 *  is a start's: codes were turned off after the field showed. */
export type PartnerCodeRefusal = "not_found" | "expired" | "own_code" | "limit" | "partner_codes_off";

/** The server's charge for each list amount it was asked about. */
export type PartnerPrices = ReadonlyMap<number, number>;

/** The check's answer for one typed code. `error`: the check could not run
 *  (network, 500); the code is neither good nor bad yet. `retryAt`: on a
 *  limit, when a slot frees (epoch ms), else null. */
export type PartnerCodeAnswer =
  | { status: "ok"; code: string; discountPercent: number; prices: PartnerPrices }
  | { status: PartnerCodeRefusal; message: PartnerSentence | null; retryAt?: number | null }
  | { status: "error" };

const REFUSALS: ReadonlySet<string> = new Set(["not_found", "expired", "own_code", "limit", "partner_codes_off"]);

/** The shortest code there is (partner_codes.code: 4 to 15 letters and digits). */
export const PARTNER_CODE_MIN = 4;
const CODE_SHAPE = /^[A-Za-z0-9]{4,15}$/;

/** Could the typed text be a code at all? ASCII letters and digits, 4 to
 *  15: anything else is never sent to the check. Pure. */
export function couldBeCode(raw: string): boolean {
  return CODE_SHAPE.test(raw.trim());
}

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

/** Are partner codes on? The check's probe: one flag read on the server,
 *  no limit slot and no Stripe call. `not_available` (the flag off), a
 *  signed-out visitor or any failure is no, so the field never shows when
 *  the starts would refuse the code. */
export async function apiPartnerCodesOn(client: SupabaseClient): Promise<boolean> {
  try {
    const res = await invokeEF<{ on?: unknown }>(client, PARTNER_CODE_CHECK, { probe: true });
    return res.on === true;
  } catch {
    return false;
  }
}

/** The typed code as the server stores it: trimmed, capitals. Only ASCII
 *  letters change case, so "ß" never turns into "SS" here. */
export function normalizeTypedCode(raw: string): string {
  return raw.trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** The answer's prices as a map, or null when one is malformed. Pure. */
function pricesOf(raw: unknown, asked: readonly number[]): PartnerPrices | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<number, number>();
  for (const p of raw as Array<Record<string, unknown>>) {
    const list = p?.list_cents;
    const charge = p?.charge_cents;
    if (!Number.isSafeInteger(list) || !Number.isSafeInteger(charge)) return null;
    if ((charge as number) < 0 || (charge as number) > (list as number)) return null;
    out.set(list as number, charge as number);
  }
  return asked.every((a) => out.has(a)) ? out : null;
}

/** consumer-partner-code-check for one typed code. `placeId`: the place
 *  being paid for, when it exists (the Upgrade page), so the server can
 *  refuse an owner's own partner code. `listCents`: every list amount the
 *  screen may charge; the answer carries the server's charge for each, and
 *  an answer missing one is an error. Never throws. */
export async function apiPartnerCodeCheck(
  client: SupabaseClient,
  input: { code: string; placeId?: string | null; listCents: readonly number[] },
): Promise<PartnerCodeAnswer> {
  const asked = [...new Set(input.listCents.filter((n) => Number.isSafeInteger(n) && n > 0))];
  try {
    const res = await invokeEF<{ partner_code?: unknown; discount_percent?: unknown; prices?: unknown }>(
      client,
      PARTNER_CODE_CHECK,
      {
        code: normalizeTypedCode(input.code),
        list_cents: asked,
        ...(input.placeId ? { place_id: input.placeId } : {}),
      },
    );
    const pct = res.discount_percent;
    const prices = pricesOf(res.prices, asked);
    if (
      typeof res.partner_code !== "string" ||
      typeof pct !== "number" ||
      !Number.isInteger(pct) ||
      pct <= 0 ||
      pct >= 100 ||
      !prices
    ) {
      return { status: "error" };
    }
    return { status: "ok", code: res.partner_code, discountPercent: pct, prices };
  } catch (err) {
    if (err instanceof EFError && err.code && REFUSALS.has(err.code)) {
      const retry = err.code === "limit" ? Date.parse(String(err.body?.retry_at ?? "")) : NaN;
      return {
        status: err.code as PartnerCodeRefusal,
        message: partnerSentenceOf(err.body),
        retryAt: Number.isFinite(retry) ? retry : null,
      };
    }
    return { status: "error" };
  }
}
