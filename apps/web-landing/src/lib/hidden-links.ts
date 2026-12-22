import type { Capabilities } from "@/lib/capabilities";

// A LINK INTO THE APP WHOSE SCREEN IS HIDDEN (MESITA-7724). The catch-all page
// hands an old guest address to the app. While a product is off
// (docs/admins/capabilities.md), an address that STARTS something of it
// answers not-found; one about something the person already holds, or money
// already moving, is handed over as always. What each address opens is the
// phone's own table (apps/mobile features/auth/links.ts).

/** Under /pay and /wallet, the addresses about money that already moved or
 *  is moving: a bill, a receipt, a gift someone sent. All the rest start a
 *  payment. */
const HELD_MONEY = /^\/(pay\/(bill|tab|receipt)|wallet\/(bill|receipt|gift))\/[^/]+$|^\/pay\/receipt$/;
/** The old query shapes of the same: a payment, a bill, a gift. */
const HELD_QUERY: Record<string, readonly string[]> = { "/pay": ["payment", "tab"], "/wallet": ["gift"] };
/** Under /me: saved cards, sending a gift, Referrals. */
const ME_MONEY = /^\/me\/(methods(\/.*)?|card|add-card|saved-card|referrals|partners)$/;

/** The capability an address starts something of, or null. */
function startsWhat(path: string, query: URLSearchParams): "payments" | "reservations" | null {
  if (/^\/(pay|wallet)(\/|$)/.test(path)) {
    if (HELD_MONEY.test(path) || HELD_QUERY[path]?.some((key) => query.has(key))) return null;
    return "payments";
  }
  if (ME_MONEY.test(path) || (path === "/me/gift" && !query.has("id"))) return "payments";
  if (/^\/reserve(\/|$)/.test(path)) return "reservations";
  return null;
}

/** Whether this guest address opens nothing now. */
export function isHiddenLink(pathname: string, query: URLSearchParams, on: Capabilities): boolean {
  const path = `/${pathname.split("/").filter(Boolean).join("/")}`;
  const starts = startsWhat(path, query);
  return starts !== null && !on[starts];
}
