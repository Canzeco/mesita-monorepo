import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";

// BACK FROM A HOSTED PAGE (MESITA-6289). Stripe Checkout (and Stripe's own
// onboarding) only return to an https address on mesita.ai, so the app hands
// them landing.mesita.ai/app/return?to=<app path>, a page that sends the
// phone on to <scheme>://<app path> with whatever Stripe appended (?refill=,
// ?plan=, ?place_create=). The page lives in apps/web-landing
// (src/lib/app-return.ts).
//
// openCheckout opens the page in the system's auth sheet and waits for that
// link. While the sheet is open the link is the sheet's: +native-intent asks
// checkoutTakesLink and drops it, so the screen that opened the sheet reads
// it once. A link that arrives with no sheet open (the guest paid in another
// browser and tapped "Open Mesita") is routed like any other and the screen
// reads it from its own address.

/** The host of the page a hosted https flow (Stripe) returns to. */
export const WEB_RETURN_HOST = "landing.mesita.ai";

/** This build's link scheme ("mesita", "mesita-dev"): app.config.ts's. */
function linkScheme(): string {
  const scheme = Constants.expoConfig?.scheme;
  return (Array.isArray(scheme) ? scheme[0] : scheme) || "mesita";
}

/** The https address that bounces back into the app at `appPath` (the page
 *  redirects to mesita://<path>; any other build's scheme, mesita-<x>, is
 *  `app=<x>`: dev, business, business-dev; apps/web-landing
 *  src/lib/app-return.ts, docs/mobile-app/two-apps.md). */
export function webReturnUrl(appPath: string): string {
  const scheme = linkScheme();
  const app = scheme.startsWith("mesita-") ? scheme.slice("mesita-".length) : null;
  return `https://${WEB_RETURN_HOST}/app/return?to=${encodeURIComponent(appPath)}${app ? `&app=${app}` : ""}`;
}

/** An app link's path without its query, as the router reads it:
 *  mesita://place/1?x=1 and /place/1 are both "/place/1". Null when it is
 *  not readable or not an app link. */
export function linkPath(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address.startsWith("/") ? `app://local${address}` : address);
  } catch {
    return null;
  }
  if (url.protocol === "https:" || url.protocol === "http:") return null;
  const host = address.startsWith("/") ? "" : url.hostname;
  return `/${[host, ...url.pathname.split("/")].filter(Boolean).join("/")}`;
}

/** The query of a link the sheet caught, as plain pairs. Pure. */
export function linkParams(address: string): Record<string, string> {
  const at = address.indexOf("?");
  if (at < 0) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(address.slice(at + 1).split("#")[0])) out[key] = value;
  return out;
}

/** The app path a checkout sheet is waiting on, while one is open. */
let waitingOn: string | null = null;

/** A link the open checkout sheet reads itself: +native-intent drops it. */
export function checkoutTakesLink(address: string): boolean {
  return waitingOn !== null && linkPath(address) === waitingOn;
}

/** How a checkout sheet ended. `returned`: Stripe sent the guest back to the
 *  app with these parameters (a success, or Checkout's own cancel link);
 *  `closed`: the guest closed the sheet; `failed`: it could not open. */
export type CheckoutEnd =
  | { kind: "returned"; params: Record<string, string> }
  | { kind: "closed" }
  | { kind: "failed" };

/** Opens a Stripe Checkout page whose return address is
 *  webReturnUrl(appPath), and waits until it comes back or is closed. */
export async function openCheckout(checkoutUrl: string, appPath: string): Promise<CheckoutEnd> {
  const path = linkPath(appPath) ?? appPath;
  const redirect = `${linkScheme()}://${path.slice(1)}`;
  waitingOn = path;
  try {
    const result = await WebBrowser.openAuthSessionAsync(checkoutUrl, redirect);
    if (result.type === "success") return { kind: "returned", params: linkParams(result.url) };
    return { kind: "closed" };
  } catch {
    return { kind: "failed" };
  } finally {
    waitingOn = null;
  }
}
