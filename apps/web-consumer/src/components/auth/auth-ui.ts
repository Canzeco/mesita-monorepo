// The sign-in screen's one control size (MESITA-5298, Pato: "make this
// design better … don't complicate"): every field and button 56px tall and
// fully round, 16px type. 52px with a 14px radius before (MESITA-3795).
export const AUTH_BUTTON_SIZE = "h-14 rounded-full text-base";
/** The outlined pill an alternative way in wears on the dark band. */
export const AUTH_ALT_BUTTON =
  "flex w-full items-center justify-center gap-2 border border-white/25 bg-transparent font-semibold text-white transition hover:bg-white/10 disabled:opacity-60";

/** The phone's green (MESITA-4286): Continue with phone and the code
 *  buttons; every other way in is the outlined pill. */
export const AUTH_PHONE_BUTTON =
  "flex w-full items-center justify-center gap-2 bg-green-600 font-semibold text-white transition hover:bg-green-700 disabled:opacity-60";

/** MESITA-5295: where Continue with Google returns to, kept across the
 *  Google round trip (auth/callback reads it once). */
export const AUTH_NEXT_COOKIE = "mesita_auth_next";

/** MESITA-6048: the way (apple | google) the button left with, kept across
 *  the same round trip; auth/callback reads it once and clears it. */
export const AUTH_WAY_COOKIE = "mesita_auth_way";

/** MESITA-6048: the way this device last signed in with (phone | google |
 *  apple), the "Last used" tag's one store. A cookie, not localStorage, so
 *  auth/callback can write it once the provider's code really turns into a
 *  session. Readable by the page (not HttpOnly); it names no one. */
export const LAST_SIGN_IN_COOKIE = "mesita_last_sign_in";

/** A year: the hint outlives any one session. */
export const LAST_SIGN_IN_MAX_AGE = 60 * 60 * 24 * 365;

/** An error line on the sign-in photo: white chip, red text. */
export const AUTH_ERROR_ON_PHOTO = "rounded-lg bg-white px-3 py-2 text-sm text-destructive";
