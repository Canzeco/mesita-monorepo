// Every path in the Business app (MESITA-3103, MESITA-3141).
// Links, router calls, redirects and Checkout return URLs build their paths
// here, never by hand. Client-safe: no server imports.
//
//   /                       sign in (Google)
//   /auth/post-signin       routes a fresh session to its place or Places
//   /places                 Places: the places you are on, Add a place, offers, who asks to join (MESITA-7554)
//   /add                    redirects to the search on /places (MESITA-6720)
//   /account                your Google account
//   /claim/<id>             claim one place (deep link: "Is this your business?")
//   /join/<id>              a team invite's join link (MESITA-6944)
//   /places/<id>/<tab>      one place's page
//   /places/<id>/activity/<tab>  one sub-page of Activity (MESITA-7147)
//   /places/<id>/payments/<view>  one sub-page of Commerce (MESITA-7230)
//   /places/<id>/rewards/<view>  one sub-page of Rewards (MESITA-7708)
//   /places/<id>/admin/<view>  one sub-page of Admin (MESITA-7260)
//   /places/<id>/settings/<view>  one sub-page of Settings (MESITA-7660)
//
// Old addresses (the phone's More, Products, top-level Payments/Rewards/
// Settings, a place's Billing, Future and Preview, "internal" for admin
// (MESITA-3143), a place's Products and Soon, now All (MESITA-3238), and a
// place's Rewards and Discounts, gone with the discount product
// (MESITA-3299), and Activity's pages from when each sat right under the
// place (MESITA-7147)) redirect in one hop from next.config.ts `redirects()`.

import { CAPABILITY_DEFAULTS, PAGE_CAPABILITY, capabilitiesAt, type Capabilities, type CapabilityName } from "./page-capability";

export const PLACES = "/places";
export const ACCOUNT = "/account";
/** The guest app (MESITA-6330), the one web-landing calls CONSUMER_URL. */
export const CONSUMER_URL = "https://mesita.ai";
/** Add a place (MESITA-6273): redirects to the search on /places (MESITA-6720).
 *  Not /places/new, so the place-id parser below never reads "new" as a place. */
export const ADD_PLACE = "/add";

// Preview is a modal on Profile (MESITA-3136). All is the one page listing
// every product, current and future (MESITA-3238).
// Payments (MESITA-3296) holds the place's Stripe account and money switches.
// Operations is Views · Likes · Bills · Vouchers · Gifts · Money
// (MESITA-3301, MESITA-3308; the ticket kinds, MESITA-4487). Bills read Visits until MESITA-7750;
// `reward-events` is Activity's Rewards, at /activity/rewards: `rewards` is the menu's own page.
// No Wallet (MESITA-3391, Pato: "wallet is for consumers, not for
// businesses"): credits are the guest's, and
// a place's ways to pay live on Payments.
// No Reviews tab (MESITA-3393, Pato: "move reviews inside Profile"): the
// reviews boxes sit under the Profile editor; /reviews redirects there.
// No General (MESITA-7443): its Reservations are Profile's last pill.
// Settings (MESITA-7660) is the place's last row: Team (MESITA-7554: each
// place has its own team, no organization) and Place, its owner's Transfer and
// Remove. Leave is on Places.
// No Stories (MESITA-4766); /stories redirects to Payments.
// Onboard is no tab (MESITA-6353): its four steps are Payments' first view until the place is
// onboarded, and the old /onboard address redirects to Payments
// (`onboardGateHref`).
// Bids (MESITA-6544): guests' bids for credits, behind the `bids` flag: off,
// no menu row and its page answers 404.
// Bids is Activity's own sub-page, `past-bids` (MESITA-6781): the live ones on
// top, the ended ones and their numbers under them. The live page, /bids, was
// the menu's first row until MESITA-7738; its address redirects there. Inbox is
// gone: its address opens the place's first page (placeHomeHref).
// Bookings (MESITA-7413) is Activity's Reservations: the tables guests booked
// through Mesita. The switch is on Profile › Settings.
const PLACE_TABS = ["views", "likes", "bookings", "reward-events", "vouchers", "past-bids", "advances", "bills", "gifts", "money", "payouts", "customers", "profile", "rewards", "premier", "payments", "card", "settings", "admin"] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** Activity's sub-pages (Monitor until MESITA-6731, Analytics until
 *  MESITA-6781): records, not configuration. One menu row, Activity, and one
 *  page at /places/<id>/activity/<tab>; the bar in its header (SubPageBar,
 *  MESITA-7676) moves between them, as Profile's does (MESITA-7147). */
export const MONITOR_TABS: readonly PlaceTab[] = ["customers", "views", "likes", "bookings", "reward-events", "vouchers", "past-bids", "advances", "bills", "gifts", "money", "payouts"];

/** The pages that wait for the place to turn payments on for the first time
 *  (MESITA-7102): Activity's Bids and money lists. Until then each
 *  stays a tab with no mark (MESITA-7634) and shows one "Activate Payments first" panel (MESITA-7228). Customers, Views, Likes,
 *  Reservations and Rewards are open from day one (Pato, 2026-12-17, MESITA-7223). */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["vouchers", "past-bids", "advances", "bills", "gifts", "money", "payouts"];

/** Business's pages (Pato, 2026-12-26, MESITA-8037): one menu row, Business,
 *  and one bar over Payments' sub-pages, Premier and Settings'. The addresses
 *  stay /payments, /premier and /settings. */
export const BUSINESS_TABS: readonly PlaceTab[] = ["payments", "premier", "settings"];

export function placeTabHref(placeId: string, tab: PlaceTab): string {
  const base = `/places/${encodeURIComponent(placeId)}`;
  return MONITOR_TABS.includes(tab) ? `${base}/activity/${tab === "reward-events" ? "rewards" : tab}` : `${base}/${tab}`;
}

/** Commerce's sub-pages (MESITA-7230). The menu has two (MESITA-7260): Account
 *  (`setup`: the steps, then the accounts behind them) and Payments (`manage`:
 *  what guests can pay you); `google` is the third (MESITA-7684): the Offer
 *  the place posts on its Google profile. `/payments` alone opens the one the place needs now. The
 *  phone keeps a copy of this list (apps/mobile/business …/access/menu.ts). */
export const COMMERCE_VIEWS = ["setup", "manage", "google"] as const;
export type CommerceView = (typeof COMMERCE_VIEWS)[number];

export function commerceHref(placeId: string, view: CommerceView, anchor?: string): string {
  return `${placeTabHref(placeId, "payments")}/${view}${anchor ? `#${anchor}` : ""}`;
}

/** The sub-page Commerce opens on. Back from Stripe is always Account's; a
 *  place still in its steps starts there; any other manages its payments. */
export function commerceLanding(onboarded: boolean, fromStripe: boolean): CommerceView {
  return fromStripe || !onboarded ? "setup" : "manage";
}

/** Settings' sub-pages (MESITA-7660, Pato 2026-12-22): Team, who runs the
 *  place, and Place, where its owner transfers or removes it. `/settings`
 *  alone, and the old `/team`, open Team (next.config.ts). */
export const SETTINGS_VIEWS = ["team", "place"] as const;
export type SettingsView = (typeof SETTINGS_VIEWS)[number];

export function settingsHref(placeId: string, view: SettingsView): string {
  return `${placeTabHref(placeId, "settings")}/${view}`;
}

/** Prepaid (Pato, 2026-12-27, MESITA-8091): the menu row for what the place
 *  sells ahead. It opens on Vouchers, Payments' `manage`; Google is beside it
 *  (MESITA-8112). Both keep their Payments addresses. */
export const PREPAID_VIEWS: readonly CommerceView[] = ["manage", "google"];

export function prepaidHref(placeId: string): string {
  return commerceHref(placeId, "manage");
}

/** Loyalty's sub-pages (MESITA-7708, MESITA-8038): Preview, the card as a
 *  guest sees it; Stamps, at `card`: its switch, numbers, settings and
 *  members; and QR, the sheet a place prints. `/rewards` alone opens Stamps
 *  (next.config.ts). Loyalty is a page of its own, apart from Prepaid
 *  (MESITA-8091), there only while the Rewards capability is on. */
export const REWARDS_VIEWS = ["preview", "card", "notifications", "qr"] as const;
export type RewardsView = (typeof REWARDS_VIEWS)[number];

export function rewardsHref(placeId: string, view: RewardsView): string {
  return `${placeTabHref(placeId, "rewards")}/${view}`;
}

/** The page that ends the place's Merchant account, which Settings › Place
 *  links to (MESITA-7751). `/payments/terminate` opens it too (next.config.ts). */
export function terminateHref(placeId: string): string {
  return `${placeTabHref(placeId, "settings")}/terminate`;
}

/** Admin's sub-pages (MESITA-7260, Pato 2026-12-17: "in admin you also add
 *  subpages… like in activity"). `/admin` alone is the first one. */
// One topic a sub-page (Pato, 2026-12-19, MESITA-7476: "better division of
// subpages"): the ranking, the Rush table, the states (reads), the staff
// actions (writes), the sources, the team, the raw data.
// States has two sub-pages (MESITA-7564, Pato 2026-12-20: "add subpage called
// Lifecycle, in states"): the list and the lifecycle. Lifecycle is an address
// of its own but no pill of its own: the States pill stands for both.
// THE ORDER is the order staff asks (MESITA-7689, Pato 2026-12-22: "a better
// way to sort them"): what the place is (States), what Mesita does to it
// (Actions), who runs it (Team), then why it shows where it does (Ranking,
// Rush) and where its facts come from (Sources). Data is gone: its Metadata
// is on States' List and its Vectors on Ranking.
export const ADMIN_VIEWS = ["status", "lifecycle", "actions", "team", "scores", "rush", "sources"] as const;
export type AdminView = (typeof ADMIN_VIEWS)[number];

/** The pills of Admin's row: every view but Lifecycle, which is under States. */
export const ADMIN_PILLS = ADMIN_VIEWS.filter((v) => v !== "lifecycle");

/** The pill a view lights: Lifecycle lights States. */
export const adminPillOf = (view: AdminView): AdminView => (view === "lifecycle" ? "status" : view);

/** The sub-page Admin opens on, and where a retired address lands. */
export const ADMIN_HOME: AdminView = "status";

export function adminHref(placeId: string, view: AdminView): string {
  return `${placeTabHref(placeId, "admin")}/${view}`;
}

export { CAPABILITY_DEFAULTS, capabilitiesAt, type Capabilities, type CapabilityName };

/** The answer as sent: a real boolean is that state, anything else the default. */
export function readCapabilities(v: unknown): Capabilities {
  const sent = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const out = { ...CAPABILITY_DEFAULTS };
  for (const name of Object.keys(out) as CapabilityName[]) if (typeof sent[name] === "boolean") out[name] = sent[name];
  return out;
}

/** Every page's capability or null: a page missing from PAGE_CAPABILITY does
 *  not compile here (MESITA-7723). */
const TAB_CAPABILITY: Record<PlaceTab, CapabilityName | null> = PAGE_CAPABILITY;

/** The capability a place page belongs to, or null. */
export function tabCapability(tab: PlaceTab): CapabilityName | null {
  return TAB_CAPABILITY[tab];
}

/** Whether a place page exists with these capabilities. */
export function tabOn(tab: PlaceTab, capabilities: Capabilities): boolean {
  const needs = TAB_CAPABILITY[tab];
  return needs === null || capabilities[needs];
}

/** The page a place opens on: the menu's first row, Activity, on Customers
 *  (MESITA-7738; the live Bids page before, MESITA-6781). */
export function placeHomeHref(placeId: string): string {
  return placeTabHref(placeId, "customers");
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

/** The server's flags a place address depends on (business-identity-get),
 *  and its capabilities (MESITA-7700); none sent reads as the defaults. */
export type PlaceTabFlags = { bids: boolean; advances?: boolean; /** `place_notices`: Loyalty lists Notifications (MESITA-8067). */ notices?: boolean; capabilities?: Capabilities };

/** Which view a place pathname shows, or null. `/places/<id>/<tab>`, or
 *  `/places/<id>/activity/<tab>` for Activity's.
 *  THE ONE GUARD (MESITA-5661): `/activity/past-bids` is no tab with
 *  `bids` off (MESITA-6544), nor `/activity/advances` with `special_vouchers`
 *  off (MESITA-7762), as any unknown address; no caller checks the
 *  flag again. A page whose capability is off is no tab either (MESITA-7700).
 *  Components
 *  ask through `usePlaceTab()` (lib/place-tab), which supplies the flag. */
export function placeTabFromPathname(pathname: string, flags: PlaceTabFlags): PlaceTab | null {
  const parts = pathname.split("/");
  if (parts[1] !== "places") return null;
  const inActivity = parts[3] === "activity";
  const seg = inActivity ? parts[4] : parts[3];
  if (seg === "past-bids" && !flags.bids) return null;
  if (seg === "advances" && !flags.advances) return null;
  // Activity's Rewards wears the menu page's word; its own name is no address.
  const tab = inActivity && seg === "rewards" ? "reward-events" : seg === "reward-events" ? undefined : PLACE_TABS.find((t) => t === seg);
  return tab && MONITOR_TABS.includes(tab) === inActivity && tabOn(tab, flags.capabilities ?? CAPABILITY_DEFAULTS) ? tab : null;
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
