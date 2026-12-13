// BACK INTO THE APP (MESITA-6289). The guest app is the phone app, and a
// hosted https flow (Stripe Checkout) may only return to an https address on
// mesita.ai. So it returns to /app/return?to=<app path>, and that page sends
// the phone on to mesita://<app path>, carrying whatever the flow appended
// (?refill=, ?plan=, ?place_create=).
//
// `to` is an address inside the app and nothing else: one leading slash, then
// letters, digits and - . _ ~ % /, with an optional query of the same plus
// & = +. No second slash up front, no scheme, no backslash, no fragment, so
// the page can never be used to send a visitor to another site.

/** The store builds' link scheme, and the other builds', chosen with `app=`
 *  (apps/mobile app.config.ts): `dev` is Mesita's development build,
 *  `business` and `business-dev` are Mesita Business's (MESITA-6832). All
 *  are Mesita's own. */
const APP_SCHEME = "mesita";
const OTHER_SCHEMES: Record<string, string> = {
  dev: "mesita-dev",
  business: "mesita-business",
  "business-dev": "mesita-business-dev",
};

const APP_PATH = /^\/(?!\/)[A-Za-z0-9\-._~%/]*(\?[A-Za-z0-9\-._~%&=+]*)?$/;
const MAX_LENGTH = 2000;

/** Whether `to` is a path of the app this page may send the phone to. */
export function isAppPath(to: string | null | undefined): to is string {
  return typeof to === "string" && to.length <= MAX_LENGTH && APP_PATH.test(to);
}

/** The app link for a return address's query, or null when `to` is not an
 *  app path. Every other parameter rides along after `to`'s own. */
export function appReturnLink(query: URLSearchParams): string | null {
  const to = query.get("to");
  if (!isAppPath(to)) return null;
  const [path, own = ""] = to.split("?");
  const params = new URLSearchParams(own);
  for (const [key, value] of query) {
    if (key !== "to" && key !== "app") params.append(key, value);
  }
  const rest = params.toString();
  if (rest.length > MAX_LENGTH) return null;
  // mesita://place/1 and mesita:///place/1 are the same address to the app.
  const app = query.get("app") ?? "";
  const scheme = Object.hasOwn(OTHER_SCHEMES, app) ? OTHER_SCHEMES[app] : APP_SCHEME;
  return `${scheme}://${path.slice(1) || "/"}${rest ? `?${rest}` : ""}`;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const PAGE_STYLE =
  "body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;background:#fff;color:#141414;text-align:center}" +
  "a{display:inline-block;padding:14px 28px;border-radius:12px;background:#141414;color:#fff;font-weight:600;text-decoration:none}" +
  "p{margin:0;max-width:32ch;line-height:1.4}";

function page(title: string, body: string): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>` +
    `<style>${PAGE_STYLE}</style></head><body>${body}</body></html>`
  );
}

/** The page that sends the phone back: it leaves at once, and keeps a button
 *  for a browser that does not follow a link to an app by itself. */
export function appReturnPage(link: string): string {
  const href = escapeHtml(link);
  // JSON, with "<" escaped, so the address can never close the script.
  const js = JSON.stringify(link).replace(/</g, "\\u003c");
  return page(
    "Back to Mesita",
    `<p>Taking you back to Mesita…</p><a href="${href}">Open Mesita</a>` +
      `<script>window.location.replace(${js});</script>`,
  );
}

// A GUEST LINK ON THE WEB (MESITA-6289). The guest app left the web, but its
// links did not: a friend's gift (/g/<key>), a shared place (/place/<id>?s=),
// a table's QR (/pay/place/<id>), a calendar event (/me/reservations). Each
// opens the same path in the app, which reads old web paths itself
// (apps/mobile features/auth/links.ts). Only the guest app's own
// first segments are sent on; anything else stays a 404 of this site.
const GUEST_ROOTS = new Set([
  "g",
  // A Referrals link (MESITA-6283): the app opens Add a place with the code.
  "r",
  "place",
  "pay",
  "wallet",
  "me",
  "home",
  "search",
  "reserve",
  "reservation",
  "reservations",
  "saved",
  "sign",
]);

// THE GUEST WEB TAKES ROOTS BACK (MESITA-6431). With GUEST_WEB on, a root
// whose page the web draws again is no longer sent to the app: `sign` left
// with J3 (MESITA-6435), Sign in is /app now and the (guest) [...path] page
// (MESITA-6439) answers /sign with a 307 there; `home` left with J4
// (MESITA-6436), /home/nearby and /home/popular are Home's lenses; `place`
// left with J5 (MESITA-6437), /place/<id> is the place's own page and a bare
// /place is this site's 404; `search` left with J6 (MESITA-6438), whose page
// is the map. `g` stays: the gift's page (MESITA-6439) still offers its
// mesita://g/<token> to a phone that has the app; so does `r`, a Referrals
// link's page (MESITA-6283), its mesita://r/<CODE>.
// Each other root leaves in the issue that builds its page.
const GUEST_WEB_ROOTS = new Set(["sign", "home", "place", "search"]);

/** The app link for a guest path and its query, or null when the path is not
 *  the guest app's. `guestWeb` is the GUEST_WEB switch (lib/guest-web.ts). */
export function guestAppLink(
  pathname: string,
  query: URLSearchParams,
  { guestWeb = false }: { guestWeb?: boolean } = {},
): string | null {
  const root = pathname.split("/")[1] ?? "";
  if (!GUEST_ROOTS.has(root)) return null;
  if (guestWeb && GUEST_WEB_ROOTS.has(root)) return null;
  const rest = query.toString();
  const to = rest ? `${pathname}?${rest}` : pathname;
  return isAppPath(to) ? `${APP_SCHEME}://${to.slice(1)}` : null;
}

/** The page a guest link opens on the web: one button into the app. It does
 *  not leave by itself, so a phone without the app shows no error. */
export function openInAppPage(link: string): string {
  return page(
    "Mesita",
    `<p>This link opens in the Mesita app.</p><a href="${escapeHtml(link)}">Open Mesita</a>`,
  );
}

/** What a wrong `to` reads: nothing leaves this page. */
export function appReturnRefusedPage(): string {
  return page("Mesita", "<p>This link can't be opened. Go back to the Mesita app.</p>");
}
