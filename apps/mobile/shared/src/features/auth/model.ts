// Pure rules: who is looking, and which gate the app is in.

import type { AppLanguage } from "@/lib/i18n/language";
import i18n from "@/lib/i18n/config";
import type { Capabilities } from "@/generated/shared/capabilities";
import { otpLine, parsePhone, type PhoneCountry } from "@/generated/shared/lib/phone-sign-in";

export type Gate = "starting" | "update" | "onboarding" | "open";

export type Profile = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  socialLevel: "private" | "public" | "instagram" | null;
  socialLock: "minor" | "no_birth_year" | null;
  sex: string | null;
  birthYear: number | null;
  /** MESITA-6277: the date of birth onboarding asks, YYYY-MM-DD. */
  birthday: string | null;
  phone: string | null;
  /** MESITA-5295: the account signs in with this number (its SMS code was typed). */
  phoneVerified: boolean;
  instagramHandle: string | null;
  instagramProvedAt: string | null;
  instagramFollowers: number | null;
  /** MESITA-5233: the photo yes and what its switch says (the server decides). */
  usePhoto: boolean;
  instagramPhotoState: "not_live" | "off" | "kept" | "own_photo" | "copied" | "pending" | "upload" | null;
  /** MESITA-5707: the language the guest chose; null = never chose, the
   *  app follows the phone's. */
  locale: AppLanguage | null;
  /** MESITA-5827: the `guest_language` flag, which consumer-profile-get
   *  answers beside the row. A write's answer has no flags: undefined, and
   *  setMyProfile keeps the one last read. */
  guestLanguage?: boolean;
  /** MESITA-5814: the `realtime` flag, read the same way: on, the app opens
   *  the guest's one Realtime channel (lib/realtime). */
  realtime?: boolean;
  /** MESITA-7700: the products Mesita has switched on (Admin › Capabilities),
   *  answered beside the row like the flags. A write's answer has none:
   *  undefined, and setMyProfile keeps the ones last read. Read them through
   *  useCapabilities, which holds the defaults. */
  capabilities?: Capabilities;
};

export type Session = {
  /** The device's own storage has answered, or took too long. */
  settled: boolean;
  guestId: string | null;
  updateRequired: boolean;
  /** What sign-in said: false until the profile saves. */
  onboarded: boolean;
  /** Said once on sign-in: "You were signed out. Sign in again." */
  notice: string | null;
  /** Development and preview only. */
  forced: Gate | null;
};

export const SIGNED_OUT: Session = {
  settled: false,
  guestId: null,
  updateRequired: false,
  onboarded: true,
  notice: null,
  forced: null,
};

const SEXES = ["male", "female", "other"];

/** The same predicate as the backend's `isOnboarded`. The last name too, since
 *  MESITA-7256: sign-up asks it, so a booking never does. */
function isComplete(p: Profile): boolean {
  return !!p.firstName?.trim() && !!p.lastName?.trim() && p.birthYear !== null && SEXES.includes(p.sex ?? "");
}

/** `profile` is undefined until one was read: a failed read is never a reason
 *  to ask for onboarding. */
export function gateOf(s: Session, profile: Profile | undefined): Gate {
  if (!s.settled) return "starting";
  if (s.forced) return s.forced;
  if (s.updateRequired) return "update";
  if (s.guestId && (profile ? !isComplete(profile) : !s.onboarded)) return "onboarding";
  return "open";
}

export const CODE_LENGTH = 6;
export const RESEND_SECONDS = 60;

/** A number typed with its own "+" and country code, as Auth wants it, or
 *  null when it cannot be one. Every send is a text Mesita pays for. */
export function toE164(typed: string): string | null {
  const digits = typed.replace(/\D/g, "");
  if (!typed.trim().startsWith("+") || digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  if (digits.startsWith("52") && digits.length !== 12) return null;
  if (digits.startsWith("1") && digits.length !== 11) return null;
  return `+${digits}`;
}

/** The picker's country and what the guest typed, as the number to text, or
 *  the sentence that says why not. A number typed with its own "+" keeps
 *  its country code; anything else is the web's rule (MESITA-5987): the
 *  country's trunk prefix dropped and its length checked. */
export function phoneOf(country: PhoneCountry, typed: string): { e164: string } | { error: string } {
  if (typed.trim().startsWith("+")) {
    const e164 = toE164(typed);
    return e164 ? { e164 } : { error: i18n.t("signIn.phone.enterFull") };
  }
  const parsed = parsePhone(country, typed);
  return parsed.ok ? { e164: parsed.e164 } : { error: i18n.t(`signIn.phone.${parsed.code}`, parsed.values) };
}

/** What a refusal reads as: the web's rule (MESITA-5987), so a failed send,
 *  a switched-off sign-in, a number another account holds and Twilio's
 *  codes each say their own sentence, and the per-number limit names the
 *  server's minutes (MESITA-5910). A lost connection says so; a refusal no
 *  rule knows reads the generic line, never the provider's English. */
export function authMessage(err: { code?: string; status?: number; message?: string; name?: string }): string {
  const line = otpLine(err, CODE_LENGTH);
  if (line.unknown && (err.name === "AuthRetryableFetchError" || /network/i.test(err.message ?? ""))) {
    return i18n.t("pay.code.noConnection");
  }
  return i18n.t(line.key, { ...line.values, ...(line.fallback ? { defaultValue: line.fallback } : {}) });
}

/** Catalog keys (MESITA-5833): the cover reads them in the guest's language. */
export const HEADLINE = "signIn.intent.plain.headline";
export const VALUE_LINE = "signIn.valueLine";
