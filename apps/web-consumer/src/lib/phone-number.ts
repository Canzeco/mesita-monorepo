// A phone number, typed: E.164 assembly and per-country length checks
// (MESITA-5899: split from ./phone-otp.ts, whose sign-in refusals read the
// client's i18next). Nothing here is client-only, so the onboarding checks
// (app/onboard/onboard-draft.ts) and any server component may import it.
//
// The rule itself is the one the phone app reads too (MESITA-5987):
// @mesita/place-profile/lib/phone-sign-in. This file picks the web's country
// and adds the English line for a reader with no catalog.

import { parsePhone as parseFor, type PhoneRefusal } from "@mesita/place-profile/lib/phone-sign-in";
import { COUNTRY_BY_CODE } from "@/lib/consumer-data";

export type { PhoneRefusal };

type PhoneParseResult =
  | { ok: true; e164: string; digits: string }
  | {
      ok: false;
      error: string;
      code: PhoneRefusal;
      values: { country?: string; digits?: number };
    };

const ENGLISH: Record<PhoneRefusal, (v: { country?: string; digits?: number }) => string> = {
  empty: () => "Enter your phone number.",
  tooShortDigits: (v) => `That number is too short — ${v.country} numbers have ${v.digits} digits.`,
  tooShort: (v) => `That number is too short for ${v.country}.`,
  tooLongDigits: (v) => `That number is too long — ${v.country} numbers have ${v.digits} digits.`,
  tooLong: (v) => `That number is too long for ${v.country}.`,
};

/**
 * Assemble strict E.164 (`+<dial><national>`, no spaces) from the picker's
 * country plus whatever the user typed. Supabase Auth rejects anything
 * looser, and Twilio bills us for the lookup either way.
 */
export function parsePhone(countryCode: string, raw: string): PhoneParseResult {
  const country = COUNTRY_BY_CODE[countryCode] ?? COUNTRY_BY_CODE.MX;
  const parsed = parseFor({ code: countryCode, name: country.name, dial: country.dial }, raw);
  if (parsed.ok) return parsed;
  return { ...parsed, error: ENGLISH[parsed.code](parsed.values) };
}
