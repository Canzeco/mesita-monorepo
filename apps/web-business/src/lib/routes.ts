// Every path in the Business app (MESITA-3103; one helper since MESITA-3141).
// Links, router calls, redirects and Checkout return URLs build their paths
// here, never by hand. Client-safe: no server imports.
//
//   /                       sign in (Google)
//   /auth/post-signin       routes a fresh session to its place or Places
//   /places                 Switch place: the search (Claim, Add and claim) over the places you run
//   /add                    redirects to the search on /places (MESITA-6720)
//   /account                your Google account
//   /claim/<id>             claim one place (deep link: "Is this your business?")
//   /places/<id>/<tab>      one place's page
//
// Old addresses (the phone's More, Products, top-level Payments/Rewards/
// Settings, a place's Billing, Future and Preview, "internal" for admin
// (MESITA-3143), a place's Products and Soon, now All (MESITA-3238), and a
// place's Rewards and Discounts, gone with the discount product
// (MESITA-3299)) redirect in one hop from next.config.ts `redirects()`.

export const PLACES = "/places";
export const ACCOUNT = "/account";
/** Add a place (MESITA-6273): redirects to the search on /places (MESITA-6720).
 *  Not /places/new, so the place-id parser below never reads "new" as a place. */
export const ADD_PLACE = "/add";

// Preview is a modal on Profile (MESITA-3136). All is the one page listing
// every product, current and future (MESITA-3238; was Soon, MESITA-3197).
// Payments (MESITA-3296) holds the place's Stripe account and money switches.
// Operations is Views · Visits · Vouchers · Gifts · Money
// (MESITA-3301; Money was Transactions, MESITA-3308; MESITA-4487 adds the
// ticket kinds). Visits is a page, not the MESITA-3202 log.
// No Wallet (MESITA-3391, Pato: "wallet is for consumers, not for
// businesses"; the MESITA-3377 mock is gone): credits are the guest's, and
// a place's ways to pay live on Payments.
// No Reviews tab (MESITA-3393, Pato: "move reviews inside Profile"): the
// reviews boxes sit under the Profile editor; /reviews redirects there.
// Reservations (MESITA-3600, Pato: "in capabilities add Reservations, only
// configure no or yes") holds its one switch, moved from Settings › Actions.
// General (MESITA-4528) gathers the pages the rail no longer lists.
// No Stories since MESITA-4766 (Instagram Stories removed); /stories
// redirects to Offers.
// Onboard (MESITA-5597, Genesis A1): Stripe, the Credit Account and the first
// credit line as three steps. It exists only while the `genesis_onboard` flag
// is on: off, the menu has no row for it and its page answers 404. On, it
// stands in place of Offers and Credit until the place is onboarded, and
// each of the three addresses redirects to the side that is open
// (MESITA-5683, `onboardGateHref`).
// Bids (MESITA-6544): guests' bids for credits, behind the `bids` flag the
// same way as Onboard: off, no menu row and its page answers 404.
// Bids is the live page, the menu's first row; past bids and their numbers are
// Performance's own page, `past-bids` (MESITA-6781). Inbox is gone: its
// address opens the place's first page (placeHomeHref).
export const PLACE_TABS = ["bids", "views", "visits", "vouchers", "past-bids", "gifts", "money", "payouts", "customers", "profile", "premier", "onboard", "payments", "general", "reservations", "all", "settings", "admin"] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** The Performance pages (Monitor until MESITA-6731, Analytics until
 *  MESITA-6781): records, not configuration. One menu row, Performance; the
 *  pills under the header move between them. */
export const MONITOR_TABS: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "past-bids", "gifts", "money", "payouts"];

/** The pages that need payments on (MESITA-6729): a lock in the
 *  strip and one "Set up payments" panel in place of the page until Stripe
 *  takes charges and the Credit Account is signed (`paymentsOn`). Customers
 *  and Views open on day one. */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["visits", "vouchers", "bids", "past-bids", "gifts", "money", "payouts"];

/** The tabs that are sections of General, not pages (MESITA-4534). */
export const GENERAL_SECTIONS: readonly PlaceTab[] = ["reservations", "settings"];

export function placeTabHref(placeId: string, tab: PlaceTab): string {
  const base = `/places/${encodeURIComponent(placeId)}`;
  return GENERAL_SECTIONS.includes(tab) ? `${base}/general#${tab}` : `${base}/${tab}`;
}

/** The page a place opens on: the menu's first row, so Bids while the `bids`
 *  flag is on, else Performance (MESITA-6781; Inbox before). */
export function placeHomeHref(placeId: string, bidsOn: boolean): string {
  return placeTabHref(placeId, bidsOn ? "bids" : "customers");
}

/** Where the onboarding gate sends a place address (MESITA-5683): Onboard
 *  until the place is onboarded, Offers after. Stripe's `?stripe=` mark on
 *  the way back from its setup travels with it, so the page that opens still
 *  says what happened. */
export function onboardGateHref(placeId: string, to: "onboard" | "payments", stripe?: string): string {
  const back = stripe === "return" || stripe === "refresh" ? `?stripe=${stripe}` : "";
  return `${placeTabHref(placeId, to)}${back}`;
}

/** Claim one place; `added` says Mesita just added it from Google. */
export function claimHref(placeId: string, opts: { added?: boolean } = {}): string {
  return `/claim/${encodeURIComponent(placeId)}${opts.added ? "?added=1" : ""}`;
}

/** An absolute URL on this origin, for Stripe Checkout's return. Browser only. */
export function returnUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

/** The server's flags a place address depends on (business-identity-get). */
export type PlaceTabFlags = { onboard: boolean; bids: boolean };

/** Which view a place pathname shows, or null. `/places/<id>/<tab>`.
 *  THE ONE GUARD (MESITA-5661): with `genesis_onboard` off, `/onboard` is no
 *  tab, as any unknown address; nor are `/bids` and `/past-bids` with `bids` off (MESITA-6544);
 *  no caller checks the flag again. Components
 *  ask through `usePlaceTab()` (lib/place-tab), which supplies the flag. */
export function placeTabFromPathname(pathname: string, flags: PlaceTabFlags): PlaceTab | null {
  const parts = pathname.split("/");
  if (parts[1] !== "places") return null;
  const seg = parts[3];
  if (seg === "onboard" && !flags.onboard) return null;
  if ((seg === "bids" || seg === "past-bids") && !flags.bids) return null;
  return (PLACE_TABS as readonly string[]).includes(seg ?? "") ? (seg as PlaceTab) : null;
}

/** The place id in a pathname, or null. */
export function placeIdFromPathname(pathname: string): string | null {
  const parts = pathname.split("/");
  return parts[1] === "places" && parts[2] && parts[2] !== "" ? decodeURIComponent(parts[2]) : null;
}

/** The place's Premier page on an upgrade flow (MESITA-6467): where a claim
 *  that Upgrade started continues once it is verified. */
export function premierWithFlow(placeId: string, flowId: string): string {
  return `${placeTabHref(placeId, "premier")}?flow=${encodeURIComponent(flowId)}`;
}
