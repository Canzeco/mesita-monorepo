// Phone sign-in's two rules, one for the web and the phone (MESITA-5987):
// the number a guest typed, as strict E.164, and the sentence an Auth or
// Twilio refusal reads as. Pure: the words are each app's i18next catalog,
// under the same `signIn.phone.*`, `signIn.otp.*`, `signIn.tooManyCodes*`
// and `signIn.twilio.*` keys, so this module carries the rule and no word
// but the Twilio fallbacks.
//
// Why the number is checked here: every send is a text Mesita pays for, and
// Supabase forwards whatever it gets to Twilio. A short or trunk-prefixed
// number is a wasted lookup, and comes back as an unreadable provider string.

/** A picker country: its ISO code, English name and dial code, no "+". */
export type PhoneCountry = { code: string; name: string; dial: string };

// National-number length by ISO country, for the markets Mesita sells in.
// Anything not listed falls back to the E.164 floor and ceiling, which still
// catches "typed 4 digits and hit send". The web's picker says UK, the
// phone's GB: both are listed.
const NATIONAL_LENGTH: Record<string, { min: number; max: number }> = {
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
  GB: { min: 10, max: 10 },
  FR: { min: 9, max: 9 },
  DE: { min: 10, max: 11 },
  IT: { min: 9, max: 10 },
  NL: { min: 9, max: 9 },
  PT: { min: 9, max: 9 },
  JP: { min: 10, max: 10 },
  AU: { min: 9, max: 9 },
};
const DEFAULT_LENGTH = { min: 7, max: 15 };

// Countries where people habitually dial a national trunk prefix that must
// NOT survive into E.164. Mexico is the one that bites daily: "1 55…" (the
// old cellular prefix) and "044/045 55…" are still muscle memory.
const TRUNK_PREFIX_ZERO: ReadonlySet<string> = new Set(["UK", "GB", "DE", "FR", "NL", "AU", "AR"]);

/** Strip formatting and national trunk prefixes, so what is left is the
 *  subscriber number. Pure digits out. */
function nationalDigits(countryCode: string, raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (countryCode === "MX") {
    if (digits.length === 13 && /^04[45]/.test(digits)) digits = digits.slice(3);
    if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  }
  if (TRUNK_PREFIX_ZERO.has(countryCode)) digits = digits.replace(/^0+/, "");
  return digits;
}

/** Why a number was refused: its catalog key under `signIn.phone`. */
export type PhoneRefusal = "empty" | "tooShortDigits" | "tooShort" | "tooLongDigits" | "tooLong";

export type PhoneParse =
  | { ok: true; e164: string; digits: string }
  | { ok: false; code: PhoneRefusal; values: { country?: string; digits?: number } };

/** Strict E.164 (`+<dial><national>`, no spaces) from the picker's country
 *  and what the guest typed, or why not. */
export function parsePhone(country: PhoneCountry, raw: string): PhoneParse {
  let digits = nationalDigits(country.code, raw);
  if (!digits) return { ok: false, code: "empty", values: {} };
  const { min, max } = NATIONAL_LENGTH[country.code] ?? DEFAULT_LENGTH;
  // MESITA-6089: a pasted "+52 81 1234 5678" is too long for a national
  // number but is one with its dial code on: drop the code when what is left
  // reads as a valid national number. A number that already fits is left be.
  if (digits.length > max && digits.startsWith(country.dial)) {
    const rest = nationalDigits(country.code, digits.slice(country.dial.length));
    if (rest.length >= min && rest.length <= max) digits = rest;
  }
  const values = { country: country.name, digits: min };
  if (digits.length < min) return { ok: false, code: min === max ? "tooShortDigits" : "tooShort", values };
  if (digits.length > max) return { ok: false, code: min === max ? "tooLongDigits" : "tooLong", values };
  return { ok: true, e164: `+${country.dial}${digits}`, digits };
}

// Supabase surfaces the provider's failure verbatim; Twilio's numeric code is
// the only reliable part of it. These are the ones a guest can trigger:
// Programmable Messaging's (2xxxx, 3xxxx) and Twilio Verify's (6xxxx,
// MESITA-5855), whichever sender the SMS hook used. The English line is the
// fallback when a catalog has no `signIn.twilio.<code>`.
export const TWILIO_MESSAGES: Record<string, string> = {
  "21211": "That number doesn't look valid. Check it and try again.",
  "21408": "We can't text that country yet. Try another number or reach out to us.",
  "21610": "That number opted out of our messages. Reply START to re-enable.",
  "21612": "We can't deliver a code to that number. Try another one.",
  "21614": "That number can't receive SMS. Try a mobile number.",
  "30003": "That phone is unreachable — check it's on and has signal.",
  "30005": "That number doesn't exist. Check it and try again.",
  "30006": "That's a landline. Use a mobile number.",
  "60200": "That number doesn't look valid. Check it and try again.",
  "60203": "Too many codes for this number. Wait a few minutes and try again.",
  "60205": "That's a landline. Use a mobile number.",
  "60410": "We can't deliver a code to that number. Try another one.",
};

/** What Supabase Auth answers with, on either client. */
export type AuthRefusal = {
  message?: string | null;
  code?: string | null;
  status?: number | null;
};

// MESITA-5758: the SMS hook refuses a number's sixth code inside an hour with
// a 429 whose message starts with these words (SIGN_IN_LIMIT_MESSAGE in
// supabase/functions/_shared/consumers/sign-in-code.ts) and ends with the
// minutes until a slot frees. Auth passes it through as the message.
const SIGN_IN_LIMIT = /too many codes for this number/i;

/** The hook's per-number refusal: the minutes to wait (null = "an hour", the
 *  hook knew no time), or undefined when this is another error. */
export function signInLimitWait(error: AuthRefusal | null): number | null | undefined {
  const message = error?.message ?? "";
  if (!SIGN_IN_LIMIT.test(message)) return undefined;
  const minutes = Number(message.match(/in (\d+) minutes?/i)?.[1]);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

/** The line a refusal reads as: a catalog key and what fills it, with an
 *  English fallback for a key a catalog may lack. `unknown` is set when no
 *  rule knew the refusal: the key is then `signIn.otp.generic`, and
 *  `message` is the provider's own text, for a client that shows it. */
export type OtpLine = {
  key: string;
  values: Record<string, unknown>;
  fallback?: string;
  unknown?: true;
  message?: string;
};

/** Map an Auth refusal to the line a guest can act on. `digits` is the
 *  code's length. Order matters: the per-number limit, the waits, then the
 *  named codes, and only then the message's own words, so a failed send or
 *  a switched-off sign-in never reads as a wrong code. */
export function otpLine(error: AuthRefusal | null, digits: number): OtpLine {
  const line = (key: string, values: Record<string, unknown> = {}): OtpLine => ({ key, values });
  if (!error) return line("signIn.otp.generic");
  const message = error.message ?? "";
  const code = error.code ?? "";

  const wait = signInLimitWait(error);
  if (wait !== undefined) {
    return wait === null ? line("signIn.tooManyCodesLater") : line("signIn.tooManyCodes", { count: wait });
  }
  if (code === "over_sms_send_rate_limit" || /only request this after/i.test(message)) {
    const seconds = message.match(/after (\d+) seconds?/i)?.[1];
    return seconds ? line("signIn.otp.holdOnSeconds", { seconds }) : line("signIn.otp.holdOn");
  }
  if (code === "over_request_rate_limit" || error.status === 429) return line("signIn.otp.tooManyAttempts");
  if (code === "sms_send_failed" || code === "validation_failed") {
    const twilio = message.match(/twilio\.com\/docs\/errors\/(\d+)/i)?.[1];
    if (twilio && twilio in TWILIO_MESSAGES) {
      return { ...line(`signIn.twilio.${twilio}`), fallback: TWILIO_MESSAGES[twilio] };
    }
    return line("signIn.otp.sendFailed");
  }
  if (code === "otp_disabled") return line("signIn.otp.disabled");
  // MESITA-5295: verifying a number another account signs in with.
  if (code === "phone_exists" || /phone.*already.*(registered|exists|use)/i.test(message)) {
    return line("signIn.otp.phoneExists");
  }
  // Supabase answers otp_expired for a wrong code too.
  if (code === "otp_expired" || /expired/i.test(message)) return line("signIn.otp.expired", { digits });
  if (code === "email_address_not_authorized" || /not authorized/i.test(message)) {
    return line("signIn.otp.emailUnavailable");
  }
  if (code === "over_email_send_rate_limit") return line("signIn.otp.tooManyEmails");
  if (/invalid|incorrect/i.test(message) && /token|otp|code/i.test(message)) {
    return line("signIn.otp.wrongCode", { digits });
  }
  const twilio = message.match(/twilio\.com\/docs\/errors\/(\d+)/i)?.[1];
  if (twilio && twilio in TWILIO_MESSAGES) {
    return { ...line(`signIn.twilio.${twilio}`), fallback: TWILIO_MESSAGES[twilio] };
  }
  return { ...line("signIn.otp.generic"), unknown: true, message };
}
