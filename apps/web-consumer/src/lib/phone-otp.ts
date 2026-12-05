// Phone-OTP helpers: E.164 assembly, per-country length validation, and
// human-readable copy for the errors Supabase Auth + Twilio actually return.
//
// Why this exists: the sign-in form used to send whatever digits the user
// typed straight to Supabase, which forwards them to Twilio. A short or
// trunk-prefixed number comes back as a raw provider string —
// "Error sending confirmation OTP to provider: The 'To' number +52555...
// is not a valid phone number. More information: https://twilio.com/..."
// — which is both unreadable and a wasted Twilio lookup we pay for.

import { COUNTRY_BY_CODE } from "@/lib/consumer-data";
import i18n from "@/i18n/config";
import type { AppLanguage } from "@/i18n/language";

/** Supabase Auth `sms.max_frequency` — one send per minute per number. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** Digits Supabase's phone provider issues (dashboard: SMS OTP length). */
export const OTP_LENGTH = 6;
/** The email code's length: the cloud's mailer_otp_length (MESITA-3777). */
export const EMAIL_OTP_LENGTH = 8;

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

type PhoneParseResult =
  | { ok: true; e164: string; digits: string }
  | { ok: false; error: string };

/**
 * Assemble strict E.164 (`+<dial><national>`, no spaces) from the picker's
 * country plus whatever the user typed. Supabase Auth rejects anything
 * looser, and Twilio bills us for the lookup either way.
 */
export function parsePhone(countryCode: string, raw: string): PhoneParseResult {
  const country = COUNTRY_BY_CODE[countryCode] ?? COUNTRY_BY_CODE.MX;
  const digits = normalizeNationalDigits(countryCode, raw);
  if (!digits) return { ok: false, error: "Enter your phone number." };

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
    };
  }
  if (digits.length > max) {
    return {
      ok: false,
      error:
        min === max
          ? `That number is too long — ${country.name} numbers have ${min} digits.`
          : `That number is too long for ${country.name}.`,
    };
  }
  return { ok: true, e164: `+${country.dial}${digits}`, digits };
}

// Supabase surfaces the provider's failure verbatim; Twilio's numeric code
// is the only reliable part of it. These are the ones a real consumer can
// actually trigger.
const TWILIO_MESSAGES = {
  "21211": "That number doesn't look valid. Check it and try again.",
  "21408":
    "We can't text that country yet. Try another number or reach out to us.",
  "21610": "That number opted out of our messages. Reply START to re-enable.",
  "21612": "We can't deliver a code to that number. Try another one.",
  "21614": "That number can't receive SMS. Try a mobile number.",
  "30003": "That phone is unreachable — check it's on and has signal.",
  "30005": "That number doesn't exist. Check it and try again.",
  "30006": "That's a landline. Use a mobile number.",
} as const satisfies Record<string, string>;

type MaybeAuthError = {
  message?: string;
  code?: string | null;
  status?: number | null;
};

// MESITA-5758: the SMS hook (webhook-auth-sms-send) refuses a number's sixth
// code inside an hour (sign_in_codes_per_phone_hour, Admin › Limits) with a
// 429 whose message starts with these words (SIGN_IN_LIMIT_MESSAGE in
// supabase/functions/_shared/consumers/sign-in-code.ts) and ends with the
// minutes until a slot frees. Auth passes it through as the error message.
const SIGN_IN_LIMIT_RE = /too many codes for this number/i;

/** The hook's per-number refusal: the minutes to wait (null = "an hour",
 *  the hook knew no time), or undefined when this is another error. */
export function signInLimitWait(
  error: MaybeAuthError | null,
): number | null | undefined {
  const message = error?.message ?? "";
  if (!SIGN_IN_LIMIT_RE.test(message)) return undefined;
  const minutes = Number(message.match(/in (\d+) minutes?/i)?.[1]);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

/**
 * Map a Supabase Auth error to copy a guest can act on. Falls through to
 * the provider's own message so we never swallow something unexpected.
 * `lang` is the language of the per-number refusal (MESITA-5758); the other
 * sentences are English, as before.
 */
export function otpErrorMessage(
  error: MaybeAuthError | null,
  digits: number = OTP_LENGTH,
  lang: AppLanguage = "en",
): string {
  if (!error) return "Something went wrong. Try again.";
  const message = error.message ?? "";
  const code = error.code ?? "";

  const wait = signInLimitWait(error);
  if (wait !== undefined) {
    return wait === null
      ? i18n.t("signIn.tooManyCodesLater", { lng: lang })
      : i18n.t("signIn.tooManyCodes", { lng: lang, count: wait });
  }

  if (
    code === "over_sms_send_rate_limit" ||
    /only request this after/i.test(message)
  ) {
    const seconds = message.match(/after (\d+) seconds?/i)?.[1];
    return seconds
      ? `Hold on — you can ask for a new code in ${seconds}s.`
      : "Hold on — you can ask for a new code in a moment.";
  }
  if (code === "over_request_rate_limit" || error.status === 429) {
    return "Too many attempts. Wait a few minutes and try again.";
  }
  // Supabase answers otp_expired for a wrong code too.
  if (code === "otp_expired" || /expired/i.test(message)) {
    return `That code isn't right or has expired. Check the ${digits} digits or ask for a new one.`;
  }
  if (code === "email_address_not_authorized" || /not authorized/i.test(message)) {
    return "Email sign-in isn't available yet. Use your phone or Google.";
  }
  if (code === "over_email_send_rate_limit") {
    return "Too many emails sent. Wait a few minutes or use your phone.";
  }
  // MESITA-5295: verifying a number another account signs in with.
  if (code === "phone_exists" || /phone.*already.*(registered|exists|use)/i.test(message)) {
    return "This number belongs to another Mesita account.";
  }
  if (code === "otp_disabled") {
    return "Phone sign-in is temporarily unavailable. Try again shortly.";
  }
  if (/invalid|incorrect/i.test(message) && /token|otp|code/i.test(message)) {
    return `That code isn't right. Check the ${digits} digits and try again.`;
  }
  const twilioCode = message.match(/twilio\.com\/docs\/errors\/(\d+)/i)?.[1];
  if (twilioCode && twilioCode in TWILIO_MESSAGES) {
    return TWILIO_MESSAGES[twilioCode as keyof typeof TWILIO_MESSAGES];
  }
  if (code === "sms_send_failed") {
    return "We couldn't send the code. Check the number and try again.";
  }
  return message ?? "Something went wrong. Try again.";
}
