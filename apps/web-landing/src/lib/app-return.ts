// BACK INTO THE APP (MESITA-6289). The guest app is the phone app, and a
// hosted https flow (Stripe Checkout) may only return to an https address on
// mesita.ai. So it returns to /app/return?to=<app path>, and that page sends
// the phone on to mesita://<app path>, carrying whatever the flow appended
// (?refill=, ?place_create=).
//
// `to` is an address inside the app and nothing else: one leading slash, then
// letters, digits and - . _ ~ % /, with an optional query of the same plus
// & = +. No second slash up front, no scheme, no backslash, no fragment, so
// the page can never be used to send a visitor to another site.

import { DS_COLOR } from "@/generated/design-system";
import { isMesitaPlaceId } from "@/lib/place-route";

/** The store builds' link scheme, and the other builds', chosen with `app=`
 *  (apps/mobile app.config.ts): `dev` is Mesita's development build,
 *  business and business-dev are Mesita Business's (MESITA-6832), wallet and
 *  wallet-dev Mesita Wallet's (MESITA-8062). All are Mesita's own. */
const APP_SCHEME = "mesita";
/** The other builds' `app=`, each the scheme mesita-<app>. */
const OTHER_APP = /^(dev|business|business-dev|wallet|wallet-dev)$/;

/** The app a return link opens, by its name on the phone. */
function appName(link: string): string {
  if (/^mesita-wallet(-dev)?:/.test(link)) return "Mesita Wallet";
  if (/^mesita-business(-dev)?:/.test(link)) return "Mesita Business";
  return "Mesita";
}

const APP_PATH = /^\/(?!\/)[A-Za-z0-9\-._~%/]*(\?[A-Za-z0-9\-._~%&=+]*)?$/;
const MAX_LENGTH = 2000;

/** Whether `to` is a path of the app this page may send the phone to. */
export function isAppPath(to: string | null | undefined): to is string {
  return typeof to === "string" && to.length <= MAX_LENGTH && APP_PATH.test(to);
}

/** The app link for a return address's query, or null when `to` is not an
 *  app path or `app` names an app this page does not know: opening Mesita
 *  instead would lose a payment made in the other app (MESITA-8062). Every
 *  other parameter rides along after `to`'s own. */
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
  if (app && !OTHER_APP.test(app)) return null;
  const scheme = OTHER_APP.test(app) ? `${APP_SCHEME}-${app}` : APP_SCHEME;
  return `${scheme}://${path.slice(1) || "/"}${rest ? `?${rest}` : ""}`;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const PAGE_STYLE =
  `body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;background:${DS_COLOR.paper};color:${DS_COLOR.ink};text-align:center}` +
  `a{display:inline-flex;align-items:center;min-height:50px;padding:0 24px;border-radius:9999px;background:${DS_COLOR.ink};color:${DS_COLOR["on-dark"]};font-weight:600;text-decoration:none}` +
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
  const name = appName(link);
  const js = JSON.stringify(link).replace(/</g, "\\u003c");
  return page(
    `Back to ${name}`,
    `<p>Taking you back to ${name}…</p><a href="${href}">Open ${name}</a>` +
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
// whose page the web draws itself is not sent to the app: `sign` (the
// (guest) [...path] page answers /sign with a 307 to /app), `home` and
// `search` (the proxy sends both to `/`, Discover), `place` (/place/<id> is
// the place's own page; a bare /place is this site's 404). `g` stays: the
// gift's page still offers its mesita://g/<token> to a phone that has the
// app.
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

/** THE QR A PLACE PRINTS (MESITA-8190), /w/<place id>: the place's card in
 *  Mesita Wallet, or null when the address holds no place id. */
export function walletPlaceLink(pathname: string): string | null {
  const id = pathname.match(/^\/w\/([^/]+)\/?$/)?.[1] ?? "";
  return isMesitaPlaceId(id) ? `${APP_SCHEME}-wallet://place/${id.toLowerCase()}/add` : null;
}

/** The page a guest link opens on the web: one button into the app. It does
 *  not leave by itself, so a phone without the app shows no error. */
export function openInAppPage(link: string): string {
  const name = appName(link);
  return page(
    name,
    `<p>This link opens in the ${name} app.</p><a href="${escapeHtml(link)}">Open ${name}</a>`,
  );
}

/** What a wrong `to` reads: nothing leaves this page. */
export function appReturnRefusedPage(): string {
  return page("Mesita", "<p>This link can't be opened. Go back to the app you paid in.</p>");
}
