// THE DOOR (docs/mobile-app/business-side.md): who may enter the Business side. The server's rule is
// the law (every business-* door takes only an account with a Google
// identity, MESITA-3105); this is the app's reading of it, so a guest who
// signed in with Apple or a phone is asked to link Google before any call
// is refused.

export type Door =
  /** Signed out: sign in with Google, then come back here. */
  | "sign-in"
  /** Signed in with no Google identity: link Google to this account. */
  | "google"
  | "in";

export function doorOf(input: {
  signedIn: boolean;
  /** The account's sign-in providers, as Auth lists them. */
  providers: readonly string[];
  /** A business-* door answered google_only: the server wins. */
  refusedGoogleOnly: boolean;
}): Door {
  if (!input.signedIn) return "sign-in";
  if (input.refusedGoogleOnly) return "google";
  return input.providers.includes("google") ? "in" : "google";
}
