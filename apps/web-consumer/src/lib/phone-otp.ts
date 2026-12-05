// Phone-OTP helpers: E.164 assembly, per-country length validation, and
// human-readable copy for the errors Supabase Auth + Twilio actually return.
//
// Why this exists: the sign-in form used to send whatever digits the user
// typed straight to Supabase, which forwards them to Twilio. A short or
// trunk-prefixed number comes back as a raw provider string —
// "Error sending confirmation OTP to provider: The 'To' number +52555...
// is not a valid phone number. More information: https://twilio.com/..."
// — which is both unreadable and a wasted Twilio lookup we pay for.

//
// The number itself (parsePhone) lives in ./phone-number.ts, which imports
// nothing client-only, so the onboarding checks a server component reaches
// can read it (MESITA-5899). This file is the browser's: its refusals read
// the client's i18next.

import i18n from "@/i18n/config";
import type { AppLanguage } from "@/i18n/language";

/** Supabase Auth `sms.max_frequency` — one send per minute per number. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** Digits Supabase's phone provider issues (dashboard: SMS OTP length). */
export const OTP_LENGTH = 6;
/** The email code's length: the cloud's mailer_otp_length (MESITA-3777). */
export const EMAIL_OTP_LENGTH = 8;

// Supabase surfaces the provider's failure verbatim; Twilio's numeric code
// is the only reliable part of it. These are the ones a real consumer can
// actually trigger: Programmable Messaging's (2xxxx, 3xxxx) and Twilio
// Verify's (6xxxx), whichever sender the SMS hook used.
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
  // MESITA-5855: the same refusals when the hook sends through Twilio Verify.
  "60200": "That number doesn't look valid. Check it and try again.",
  "60203": "Too many codes for this number. Wait a few minutes and try again.",
  "60205": "That's a landline. Use a mobile number.",
  "60410": "We can't deliver a code to that number. Try another one.",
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
 * `lang` is the language every sentence reads in (MESITA-5758 for the
 * per-number refusal, MESITA-5819 for the rest): `signIn.otp.*` and
 * `signIn.twilio.*` of the catalogs.
 */
export function otpErrorMessage(
  error: MaybeAuthError | null,
  digits: number = OTP_LENGTH,
  lang: AppLanguage = "en",
): string {
  const say = (key: string, values: Record<string, unknown> = {}) =>
    i18n.t(key, { lng: lang, ...values });
  if (!error) return say("signIn.otp.generic");
  const message = error.message ?? "";
  const code = error.code ?? "";

  const wait = signInLimitWait(error);
  if (wait !== undefined) {
    return wait === null
      ? say("signIn.tooManyCodesLater")
      : say("signIn.tooManyCodes", { count: wait });
  }

  if (
    code === "over_sms_send_rate_limit" ||
    /only request this after/i.test(message)
  ) {
    const seconds = message.match(/after (\d+) seconds?/i)?.[1];
    return seconds
      ? say("signIn.otp.holdOnSeconds", { seconds })
      : say("signIn.otp.holdOn");
  }
  if (code === "over_request_rate_limit" || error.status === 429) {
    return say("signIn.otp.tooManyAttempts");
  }
  // Supabase answers otp_expired for a wrong code too.
  if (code === "otp_expired" || /expired/i.test(message)) {
    return say("signIn.otp.expired", { digits });
  }
  if (code === "email_address_not_authorized" || /not authorized/i.test(message)) {
    return say("signIn.otp.emailUnavailable");
  }
  if (code === "over_email_send_rate_limit") {
    return say("signIn.otp.tooManyEmails");
  }
  // MESITA-5295: verifying a number another account signs in with.
  if (code === "phone_exists" || /phone.*already.*(registered|exists|use)/i.test(message)) {
    return say("signIn.otp.phoneExists");
  }
  if (code === "otp_disabled") {
    return say("signIn.otp.disabled");
  }
  if (/invalid|incorrect/i.test(message) && /token|otp|code/i.test(message)) {
    return say("signIn.otp.wrongCode", { digits });
  }
  const twilioCode = message.match(/twilio\.com\/docs\/errors\/(\d+)/i)?.[1];
  if (twilioCode && twilioCode in TWILIO_MESSAGES) {
    return say(`signIn.twilio.${twilioCode}`, {
      defaultValue: TWILIO_MESSAGES[twilioCode as keyof typeof TWILIO_MESSAGES],
    });
  }
  if (code === "sms_send_failed") {
    return say("signIn.otp.sendFailed");
  }
  return message || say("signIn.otp.generic");
}
