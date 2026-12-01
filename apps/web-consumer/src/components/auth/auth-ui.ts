// The sign-in sheet's one button size (MESITA-3795): the code button and
// Verify share it, 52px tall, a 14px radius and 16px type, a
// step up from the app-wide PRIMARY_BUTTON_CLASS (48px) because these are
// the screen's only actions.
export const AUTH_BUTTON_SIZE = "h-13 rounded-[14px] text-base";

/** MESITA-5295: where Continue with Google returns to, kept across the
 *  Google round trip (auth/callback reads it once). */
export const AUTH_NEXT_COOKIE = "mesita_auth_next";
