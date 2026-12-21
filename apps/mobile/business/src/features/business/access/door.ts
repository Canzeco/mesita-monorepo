// THE DOOR (docs/mobile-app/business-side.md): who may enter the Business side. The server's rule is
// the law (every business-* door takes an account with a Google identity or
// a confirmed email-code identity, isBusinessAccount, MESITA-3105 widened by
// MESITA-7565); this is the app's reading of it, so a guest who signed in
// with Apple or a phone is asked to link Google before any call is refused.

export type Door =
  /** Signed out: sign in with Google or an email code, then come back here. */
  | "sign-in"
  /** Signed in with neither Google nor an email code: link Google to this account. */
  | "google"
  | "in";

/** The ways in Business takes, as Auth names the providers (MESITA-7582). */
const BUSINESS_WAYS: readonly string[] = ["google", "email"];

export function doorOf(input: {
  signedIn: boolean;
  /** The account's sign-in providers, as Auth lists them. */
  providers: readonly string[];
  /** A business-* door answered google_only: the server wins. */
  refusedGoogleOnly: boolean;
}): Door {
  if (!input.signedIn) return "sign-in";
  if (input.refusedGoogleOnly) return "google";
  return input.providers.some((p) => BUSINESS_WAYS.includes(p)) ? "in" : "google";
}

/** The sign-in's email, trimmed and lower-cased, or null when it is not a
 *  full address (the web's EmailCodeSignIn, MESITA-7565). */
export function emailOf(typed: string): string | null {
  const email = typed.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Auth's email code has 8 digits (mailer_otp_length). */
export const EMAIL_CODE_LENGTH = 8;
