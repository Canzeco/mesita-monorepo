// Every path in the Business app (MESITA-3103, MESITA-3141).
// Links, router calls, redirects and Checkout return URLs build their paths
// here, never by hand. Client-safe: no server imports.
//
//   /                       sign in (Google)
//   /auth/post-signin       routes a fresh session to its place or Places
//   /places                 Places: the search (Claim, Add and claim), the places you run, your requests
//   /add                    redirects to the search on /places (MESITA-6720)
//   /account                your Google account
//   /organizations          opens your own (MESITA-7469)
//   /organizations/<id>     one page, three pills: its places, its team, the organization (MESITA-7545)
//   /claim/<id>             claim one place (deep link: "Is this your business?")
//   /join/<id>              a team invite's join link (MESITA-6944)
//   /places/<id>/<tab>      one place's page
//   /places/<id>/activity/<tab>  one sub-page of Activity (MESITA-7147)
//   /places/<id>/payments/<view>  one sub-page of Commerce (MESITA-7230)
//   /places/<id>/admin/<view>  one sub-page of Admin (MESITA-7260)
//
// Old addresses (the phone's More, Products, top-level Payments/Rewards/
// Settings, a place's Billing, Future and Preview, "internal" for admin
// (MESITA-3143), a place's Products and Soon, now All (MESITA-3238), and a
// place's Rewards and Discounts, gone with the discount product
// (MESITA-3299), and Activity's pages from when each sat right under the
// place (MESITA-7147)) redirect in one hop from next.config.ts `redirects()`.

export const PLACES = "/places";
export const ACCOUNT = "/account";
/** The guest app (MESITA-6330), the one web-landing calls CONSUMER_URL. */
export const CONSUMER_URL = "https://mesita.ai";
/** Name a business and say which places are in it (MESITA-7443). */
export const ORGANIZATIONS = "/organizations";

export function organizationHref(id: string): string {
  return `${ORGANIZATIONS}/${encodeURIComponent(id)}`;
}

/** A pill of the organization's page (MESITA-7545): Places is the plain
 *  address; `add` opens its search. */
export type OrganizationTab = "places" | "team" | "organization";
export function organizationTabHref(id: string, tab: OrganizationTab, add = false): string {
  const query = new URLSearchParams();
  if (tab !== "places") query.set("tab", tab);
  if (add) query.set("add", "1");
  return `${organizationHref(id)}${query.size > 0 ? `?${query}` : ""}`;
}

/** The organization id in a pathname, or null. */
export function organizationIdFromPathname(pathname: string): string | null {
  const parts = pathname.split("/");
  return parts[1] === "organizations" && parts[2] ? decodeURIComponent(parts[2]) : null;
}
/** Add a place (MESITA-6273): redirects to the search on /places (MESITA-6720).
 *  Not /places/new, so the place-id parser below never reads "new" as a place. */
export const ADD_PLACE = "/add";

// Preview is a modal on Profile (MESITA-3136). All is the one page listing
// every product, current and future (MESITA-3238).
// Payments (MESITA-3296) holds the place's Stripe account and money switches.
// Operations is Views · Likes · Visits · Vouchers · Gifts · Money
// (MESITA-3301, MESITA-3308; the ticket kinds, MESITA-4487). Visits is a page, not the MESITA-3202 log.
// No Wallet (MESITA-3391, Pato: "wallet is for consumers, not for
// businesses"): credits are the guest's, and
// a place's ways to pay live on Payments.
// No Reviews tab (MESITA-3393, Pato: "move reviews inside Profile"): the
// reviews boxes sit under the Profile editor; /reviews redirects there.
// No General (MESITA-7443): its Reservations are Profile's last pill; the team is the Organization page's; Leave is on Account.
// No Stories (MESITA-4766); /stories redirects to Offers.
// Onboard is no tab (MESITA-6353): its four steps are Payments' first view until the place is
// onboarded, and the old /onboard address redirects to Payments
// (`onboardGateHref`).
// Bids (MESITA-6544): guests' bids for credits, behind the `bids` flag: off,
// no menu row and its page answers 404.
// Bids is the live page, the menu's first row; past bids and their numbers are
// Activity's own page, `past-bids` (MESITA-6781). Inbox is gone: its
// address opens the place's first page (placeHomeHref).
// Bookings (MESITA-7413) is Activity's Reservations: the tables guests booked
// through Mesita. The switch is on Profile › Settings.
const PLACE_TABS = ["bids", "views", "likes", "bookings", "visits", "vouchers", "past-bids", "gifts", "money", "payouts", "customers", "profile", "premier", "payments", "admin"] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** Activity's sub-pages (Monitor until MESITA-6731, Analytics until
 *  MESITA-6781): records, not configuration. One menu row, Activity, and one
 *  page at /places/<id>/activity/<tab>; the pills under its header move
 *  between them, as Profile's do (MESITA-7147). */
export const MONITOR_TABS: readonly PlaceTab[] = ["customers", "views", "likes", "bookings", "visits", "vouchers", "past-bids", "gifts", "money", "payouts"];

/** The pages that wait for the place to turn payments on for the first time
 *  (MESITA-7102): the live bids and Activity's money lists. Until then each
 *  wears a padlock and shows one "Activate Commerce first" panel (MESITA-7228). Customers, Views, Likes
 *  and Reservations are open from day one (Pato, 2026-12-17, MESITA-7223). */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["bids", "visits", "vouchers", "past-bids", "gifts", "money", "payouts"];

export function placeTabHref(placeId: string, tab: PlaceTab): string {
  const base = `/places/${encodeURIComponent(placeId)}`;
  return MONITOR_TABS.includes(tab) ? `${base}/activity/${tab}` : `${base}/${tab}`;
}

/** Commerce's sub-pages (MESITA-7230). The menu has two (MESITA-7260): Account
 *  (`setup`: the steps, then the accounts behind them) and Payments (`manage`:
 *  what guests can pay you). `terminate` is a page Account links to at its
 *  end. `/payments` alone opens the one the place needs now. */
export const COMMERCE_VIEWS = ["setup", "manage", "terminate"] as const;
export type CommerceView = (typeof COMMERCE_VIEWS)[number];

export function commerceHref(placeId: string, view: CommerceView, anchor?: string): string {
  return `${placeTabHref(placeId, "payments")}/${view}${anchor ? `#${anchor}` : ""}`;
}

/** The sub-page Commerce opens on. Back from Stripe is always Account's; a
 *  place still in its steps starts there; any other manages its payments. */
export function commerceLanding(onboarded: boolean, fromStripe: boolean): CommerceView {
  return fromStripe || !onboarded ? "setup" : "manage";
}

/** Admin's sub-pages (MESITA-7260, Pato 2026-12-17: "in admin you also add
 *  subpages… like in activity"). `/admin` alone is the first one. */
// One topic a sub-page (Pato, 2026-12-19, MESITA-7476: "better division of
// subpages"): the ranking, the Rush table, the states (reads), the staff
// actions (writes), the sources, the team, the raw data.
export const ADMIN_VIEWS = ["scores", "rush", "status", "actions", "sources", "team", "data"] as const;
export type AdminView = (typeof ADMIN_VIEWS)[number];

export function adminHref(placeId: string, view: AdminView): string {
  return `${placeTabHref(placeId, "admin")}/${view}`;
}

/** The page a place opens on: the menu's first row, so Bids while the `bids`
 *  flag is on, else Activity (MESITA-6781; Inbox before). */
export function placeHomeHref(placeId: string, bidsOn: boolean): string {
  return placeTabHref(placeId, bidsOn ? "bids" : "customers");
}

/** Where the old /onboard address sends a place (MESITA-5683, MESITA-6353):
 *  Payments. Stripe's `?stripe=` mark on the way back from its setup travels
 *  with it, so the page that opens still says what happened. */
export function onboardGateHref(placeId: string, to: "payments", stripe?: string): string {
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
export type PlaceTabFlags = { bids: boolean };

/** Which view a place pathname shows, or null. `/places/<id>/<tab>`, or
 *  `/places/<id>/activity/<tab>` for Activity's.
 *  THE ONE GUARD (MESITA-5661): `/bids` and `/past-bids` are no tab with
 *  `bids` off (MESITA-6544), as any unknown address; no caller checks the
 *  flag again. Components
 *  ask through `usePlaceTab()` (lib/place-tab), which supplies the flag. */
export function placeTabFromPathname(pathname: string, flags: PlaceTabFlags): PlaceTab | null {
  const parts = pathname.split("/");
  if (parts[1] !== "places") return null;
  const inActivity = parts[3] === "activity";
  const seg = inActivity ? parts[4] : parts[3];
  if ((seg === "bids" || seg === "past-bids") && !flags.bids) return null;
  const tab = PLACE_TABS.find((t) => t === seg);
  return tab && MONITOR_TABS.includes(tab) === inActivity ? tab : null;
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
