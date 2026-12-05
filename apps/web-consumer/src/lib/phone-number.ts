// A phone number, typed: E.164 assembly and per-country length checks
// (MESITA-5899: split from ./phone-otp.ts, whose sign-in refusals read the
// client's i18next). Nothing here is client-only, so the onboarding checks
// (app/onboard/onboard-draft.ts) and any server component may import it.
//
// Why this exists: the sign-in form used to send whatever digits the user
// typed straight to Supabase, which forwards them to Twilio. A short or
// trunk-prefixed number is a wasted Twilio lookup we pay for.

import { COUNTRY_BY_CODE } from "@/lib/consumer-data";

// National-number length by ISO country, for the markets we actually sell
// in. Anything not listed falls back to the E.164 floor/ceiling, which
// still catches the common "typed 4 digits and hit send" case.
const NATIONAL_LENGTH = {
  MX: { min: 10, max: 10 },
  US: { min: 10, max: 10 },
  CA: { min: 10, max: 10 },
  DO: { min: 10, max: 10 },
  PR: { min: 10, max: 10 },
  ES: { min: 9, max: 9 },
  AR: { min: 10, max: 11 },
  CO: { min: 10, max: 10 },
  CL: { min: 9, max: 9 },
  PE: { min: 9, max: 9 },
  BR: { min: 10, max: 11 },
  UK: { min: 10, max: 10 },
  FR: { min: 9, max: 9 },
  DE: { min: 10, max: 11 },
  IT: { min: 9, max: 10 },
  NL: { min: 9, max: 9 },
  PT: { min: 9, max: 9 },
  JP: { min: 10, max: 10 },
  AU: { min: 9, max: 9 },
} as const satisfies Record<string, { min: number; max: number }>;
const DEFAULT_LENGTH = { min: 7, max: 15 };

// Countries where people habitually dial a national trunk prefix that must
// NOT survive into E.164. Mexico is the one that bites us daily: "1 55…"
// (the old cellular prefix) and "044/045 55…" are still muscle memory.
const TRUNK_PREFIX_ZERO: ReadonlySet<string> = new Set([
  "UK",
  "DE",
  "FR",
  "NL",
  "AU",
  "AR",
]);

/**
 * Strip formatting and national trunk prefixes so what's left is the true
 * subscriber number. Pure digits out.
 */
function normalizeNationalDigits(countryCode: string, raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (countryCode === "MX") {
    // 045 / 044 <10-digit mobile>, and the legacy "1" long-distance prefix.
    if (digits.length === 13 && /^04[45]/.test(digits))
      digits = digits.slice(3);
    if (digits.length === 11 && digits.startsWith("1"))
      digits = digits.slice(1);
  }
  if (TRUNK_PREFIX_ZERO.has(countryCode)) {
    digits = digits.replace(/^0+/, "");
  }
  return digits;
}

/** Why a number was refused, as its catalog key under `signIn.phone`
 *  (MESITA-5819): a client screen reads `error` in the guest's language from
 *  it; `error` itself is the English line, for a reader with no catalog. */
export type PhoneRefusal = "empty" | "tooShortDigits" | "tooShort" | "tooLongDigits" | "tooLong";

type PhoneParseResult =
  | { ok: true; e164: string; digits: string }
  | {
      ok: false;
      error: string;
      code: PhoneRefusal;
      values: { country?: string; digits?: number };
    };

/**
 * Assemble strict E.164 (`+<dial><national>`, no spaces) from the picker's
 * country plus whatever the user typed. Supabase Auth rejects anything
 * looser, and Twilio bills us for the lookup either way.
 */
export function parsePhone(countryCode: string, raw: string): PhoneParseResult {
  const country = COUNTRY_BY_CODE[countryCode] ?? COUNTRY_BY_CODE.MX;
  const digits = normalizeNationalDigits(countryCode, raw);
  if (!digits) return { ok: false, error: "Enter your phone number.", code: "empty", values: {} };

  const { min, max } =
    NATIONAL_LENGTH[countryCode as keyof typeof NATIONAL_LENGTH] ??
    DEFAULT_LENGTH;
  if (digits.length < min) {
    return {
      ok: false,
      error:
        min === max
          ? `That number is too short — ${country.name} numbers have ${min} digits.`
          : `That number is too short for ${country.name}.`,
      code: min === max ? "tooShortDigits" : "tooShort",
      values: { country: country.name, digits: min },
    };
  }
  if (digits.length > max) {
    return {
      ok: false,
      error:
        min === max
          ? `That number is too long — ${country.name} numbers have ${min} digits.`
          : `That number is too long for ${country.name}.`,
      code: min === max ? "tooLongDigits" : "tooLong",
      values: { country: country.name, digits: min },
    };
  }
  return { ok: true, e164: `+${country.dial}${digits}`, digits };
}
