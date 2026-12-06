// Phone-OTP helpers: the code's length, the resend wait, and human-readable
// copy for the errors Supabase Auth + Twilio actually return.
//
// The number itself (parsePhone) lives in ./phone-number.ts, which imports
// nothing client-only, so the onboarding checks a server component reaches
// can read it (MESITA-5899). This file is the browser's: its refusals read
// the client's i18next.
//
// Which line a refusal reads as is the rule the phone app reads too
// (MESITA-5987): @mesita/place-profile/lib/phone-sign-in's otpLine.

import { otpLine, signInLimitWait, type AuthRefusal } from "@mesita/place-profile/lib/phone-sign-in";
import i18n from "@/i18n/config";
import type { AppLanguage } from "@/i18n/language";

export { signInLimitWait };

/** Supabase Auth `sms.max_frequency` — one send per minute per number. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** Digits Supabase's phone provider issues (dashboard: SMS OTP length). */
export const OTP_LENGTH = 6;
/** The email code's length: the cloud's mailer_otp_length (MESITA-3777). */
export const EMAIL_OTP_LENGTH = 8;

/**
 * Map a Supabase Auth error to copy a guest can act on. Falls through to
 * the provider's own message so we never swallow something unexpected.
 * `lang` is the language every sentence reads in (MESITA-5758 for the
 * per-number refusal, MESITA-5819 for the rest): `signIn.otp.*` and
 * `signIn.twilio.*` of the catalogs.
 */
export function otpErrorMessage(
  error: AuthRefusal | null,
  digits: number = OTP_LENGTH,
  lang: AppLanguage = "en",
): string {
  const line = otpLine(error, digits);
  if (line.unknown && line.message) return line.message;
  return i18n.t(line.key, {
    lng: lang,
    ...line.values,
    ...(line.fallback ? { defaultValue: line.fallback } : {}),
  });
}
