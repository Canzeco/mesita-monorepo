import type { CookieOptions } from "@supabase/ssr";

// THE GUEST'S SESSION LIVES ON THE SERVER ONLY (MESITA-7705). No script on
// the page can read it, and because the server sets it, Safari keeps it past
// the seven days it gives a cookie that a script set.
export const SESSION_COOKIE: CookieOptions = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  maxAge: 400 * 24 * 60 * 60,
};
