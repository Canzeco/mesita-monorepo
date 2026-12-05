// Pure rules: who is looking, and which gate the app is in.

import type { AppLanguage } from "@/lib/i18n/language";
import i18n from "@/lib/i18n/config";

export type Gate = "starting" | "update" | "suspended" | "onboarding" | "open";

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
  phone: string | null;
  /** MESITA-5295: the account signs in with this number (its SMS code was typed). */
  phoneVerified: boolean;
  isVip: boolean;
  instagramHandle: string | null;
  instagramProvedAt: string | null;
  instagramVipStatus: "eligible" | "not_enough" | "not_public" | "unconfirmed" | null;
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
};

export type Session = {
  /** The device's own storage has answered, or took too long. */
  settled: boolean;
  guestId: string | null;
  updateRequired: boolean;
  /** The server's sentence. */
  suspended: string | null;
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
  suspended: null,
  onboarded: true,
  notice: null,
  forced: null,
};

const SEXES = ["male", "female", "other"];

/** The same predicate as the backend's `isOnboarded`. */
export function isComplete(p: Profile): boolean {
  return !!p.firstName?.trim() && !!p.lastName?.trim() && p.birthYear !== null && SEXES.includes(p.sex ?? "");
}

/** `profile` is undefined until one was read: a failed read is never a reason
 *  to ask for onboarding. */
export function gateOf(s: Session, profile: Profile | undefined): Gate {
  if (!s.settled) return "starting";
  if (s.forced) return s.forced;
  if (s.updateRequired) return "update";
  if (s.suspended !== null) return "suspended";
  if (s.guestId && (profile ? !isComplete(profile) : !s.onboarded)) return "onboarding";
  return "open";
}

export const CODE_LENGTH = 6;
export const RESEND_SECONDS = 60;

/** The number as Auth wants it, or null when it cannot be one. Every send is
 *  a text Mesita pays for. */
export function toE164(typed: string): string | null {
  const digits = typed.replace(/\D/g, "");
  if (!typed.trim().startsWith("+") || digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  if (digits.startsWith("52") && digits.length !== 12) return null;
  if (digits.startsWith("1") && digits.length !== 11) return null;
  return `+${digits}`;
}

/** The SMS hook's per-number refusal (MESITA-5758): its first words, the
 *  server's SIGN_IN_LIMIT_MESSAGE, and the minutes it names. */
const SIGN_IN_LIMIT = /^Too many codes for this number\./i;

/** The minutes the hook's refusal names; null when it named none ("in an
 *  hour"); undefined when this is not that refusal. The web's
 *  signInLimitWait. */
export function signInLimitWait(message: string): number | null | undefined {
  if (!SIGN_IN_LIMIT.test(message.trim())) return undefined;
  const minutes = Number(message.match(/in (\d+) minutes?/i)?.[1]);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

/** A wrong and an expired code share one message: Auth answers the same.
 *  The per-number refusal says when to try again, the server's minutes
 *  (MESITA-5910). */
export function authMessage(err: { code?: string; status?: number; message?: string; name?: string }): string {
  const text = err.message ?? "";
  const wait = signInLimitWait(text);
  if (wait !== undefined) {
    if (wait === null) return i18n.t("signIn.tooManyCodesLater");
    return i18n.t("signIn.tooManyCodes", { count: wait });
  }
  if (err.code === "over_sms_send_rate_limit") return i18n.t("signIn.otp.justSent");
  if (err.code === "over_request_rate_limit" || err.status === 429) {
    return i18n.t("signIn.otp.tooManyTries");
  }
  if (err.code === "otp_expired" || /token|otp/i.test(text)) {
    return i18n.t("signIn.otp.badCode");
  }
  if (err.name === "AuthRetryableFetchError" || /network/i.test(text)) return i18n.t("pay.code.noConnection");
  if (err.code === "sms_send_failed" || err.code === "validation_failed") {
    return i18n.t("signIn.otp.sendFailed");
  }
  if (err.code === "otp_disabled") return i18n.t("signIn.otp.phoneOff");
  return i18n.t("signIn.otp.generic");
}

/** Catalog keys (MESITA-5833): the cover reads them in the guest's language. */
export const HEADLINE = "signIn.intent.plain.headline";
export const VALUE_LINE = "signIn.valueLine";
