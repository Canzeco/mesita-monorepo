import type { IconName } from "@/components/icon";
import { CAPABILITY_DEFAULTS, capabilitiesAt, PAGE_CAPABILITY, type Capabilities, type CapabilityName } from "@/generated/business/page-capability";

// THE MENU (docs/mobile-app/business-side.md): the web's BusinessShell `menu()`, row for row
// (apps/web-business/src/components/shell/BusinessShell.tsx and
// place-tab-meta.ts). Names stay English, as on the web; the icons are the
// app's lucide twins of the web's Phosphor ones.

/** The place pages. The web's /money is `card-payments` here: the page's own name. */
const PLACE_TABS = [
  "customers",
  "views",
  "likes",
  "bookings",
  // Activity's Rewards, the web's /activity/rewards (MESITA-7750): `rewards` below is the menu's page.
  "reward-events",
  // Visits until MESITA-7750; its old address still opens it.
  "bills",
  "vouchers",
  "past-bids",
  // What Mesita paid the place ahead (MESITA-7762).
  "advances",
  "gifts",
  "card-payments",
  "payouts",
  "profile",
  // The guests' visits card (MESITA-7708): Card and QR, its sub-pages (REWARDS_VIEWS).
  "rewards",
  "premier",
  "payments",
  // The place's own Mesita card (MESITA-7758): not available yet.
  "card",
  // Settings (MESITA-7660): Team and Place, its sub-pages (SETTINGS_VIEWS).
  "settings",
  // Old addresses, kept for old links: each opens Settings › Team. Team was
  // its own page (MESITA-7554), and General before it (MESITA-7443).
  "team",
  "general",
  "admin",
] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

export { CAPABILITY_DEFAULTS, capabilitiesAt, type Capabilities };

/** The capability each place page belongs to, or null: the web's own list
 *  (PAGE_CAPABILITY, copied by sync-shared), under this app's names. A page
 *  with no line does not compile (MESITA-7723). */
const { money, ...SHARED } = PAGE_CAPABILITY;
const TAB_CAPABILITY: Record<PlaceTab, CapabilityName | null> = {
  ...SHARED,
  "card-payments": money,
  team: PAGE_CAPABILITY.settings,
  general: PAGE_CAPABILITY.settings,
};

/** Whether a place page exists with these capabilities. */
export function tabOn(tab: PlaceTab, capabilities: Capabilities): boolean {
  const needs = TAB_CAPABILITY[tab];
  return needs === null || capabilities[needs];
}

/** Each page's name and icon. `line` is its key in the `tabs` catalog. */
export const TAB_META: Record<PlaceTab, { label: string; icon: IconName; line: string }> = {
  customers: { label: "Customers", icon: "users", line: "customers" },
  // Views (the web's common.label.views).
  views: { label: "Views", icon: "eye", line: "views" },
  // Apart from Views (Pato, MESITA-7262).
  likes: { label: "Likes", icon: "heart", line: "likes" },
  // Activity's Reservations: the tables guests booked through Mesita (MESITA-7413).
  bookings: { label: "Reservations", icon: "calendar-check", line: "bookings" },
  // MESITA-8036: Bills is the bills page with the card's stamps and rewards on
  // it. A place with the card and no payments has the stamps alone, under the
  // same name; the two are never choices together (activityChoices).
  "reward-events": { label: "Bills", icon: "badge-check", line: "reward-events" },
  bills: { label: "Bills", icon: "receipt", line: "bills" },
  // Reads Prepayments (Pato, 2026-12-27, MESITA-8087); the page key stays.
  vouchers: { label: "Prepayments", icon: "ticket", line: "vouchers" },
  // Activity's Bids, behind the `bids` flag (MESITA-6544): the live ones, the
  // numbers and the past ones (MESITA-7738).
  "past-bids": { label: "Bids", icon: "hand-coins", line: "past-bids" },
  // Behind the `special_vouchers` flag (MESITA-7762). Reads Injections (MESITA-8087).
  advances: { label: "Injections", icon: "banknote", line: "advances" },
  gifts: { label: "Gifts", icon: "gift", line: "gifts" },
  "card-payments": { label: "Card payments", icon: "card", line: "money" },
  payouts: { label: "Payouts", icon: "landmark", line: "payouts" },
  profile: { label: "Profile", icon: "store", line: "profile" },
  // Reads Loyalty (Pato, 2026-12-27, MESITA-8091; Offers for a day,
  // MESITA-8087); the page key stays.
  rewards: { label: "Loyalty", icon: "badge-check", line: "rewards" },
  premier: { label: "Premier", icon: "megaphone", line: "premier" },
  // Payments (Pato, 2026-12-22, MESITA-7711; it read Commerce since MESITA-7111).
  payments: { label: "Business", icon: "dollar-sign", line: "payments" },
  card: { label: "Card", icon: "card", line: "card" },
  // The place's team (MESITA-7554) and, for its owner, Transfer and Remove (MESITA-7660).
  settings: { label: "Settings", icon: "settings", line: "settings" },
  team: { label: "Settings", icon: "settings", line: "settings" },
  general: { label: "Settings", icon: "settings", line: "settings" },
  admin: { label: "Admin", icon: "shield-check", line: "admin" },
};

/** Prepaid (Pato, 2026-12-27, MESITA-8091; the web's PREPAID_META): the menu
 *  row and page title over Payments' `manage` page, what guests can buy
 *  ahead. No PlaceTab of its own; its line is `tabs.line.loyaltyVouchers`. */
export const PREPAID_META: { label: string; icon: IconName } = { label: "Prepaid", icon: "ticket" };

/** Activity, the one menu row and page title over PERFORMANCE_TABS (MESITA-7147). */
export const ACTIVITY_META: { label: string; icon: IconName } = { label: "Activity", icon: "chart-column" };

export const PLACES = "/business/places";
const ADD_PLACE = "/business/add";
const ACCOUNT = "/business/account";
export const GOOGLE = "/business/google";

export function placeHref(placeId: string, tab: PlaceTab): string {
  return `/business/place/${encodeURIComponent(placeId)}/${tab}`;
}

/** The place with no page named: its route opens HOME_TAB. */
export function placeRoot(placeId: string): string {
  return `/business/place/${encodeURIComponent(placeId)}`;
}

/** Where a place opens (the web's placeHomeHref): the menu's first row,
 *  Activity, on Customers (MESITA-7738; the live bids before). */
export const HOME_TAB: PlaceTab = "customers";

export function claimHref(placeId: string): string {
  return `/business/claim/${encodeURIComponent(placeId)}`;
}

/** Commerce's sub-pages (the web's COMMERCE_VIEWS, MESITA-7230): Account,
 *  Payments, Google (MESITA-7684: the web's page; the phone opens Commerce
 *  for it until its own page is built). Ending the account is Settings ›
 *  Place's (MESITA-7751). */
export const COMMERCE_VIEWS = ["setup", "manage", "google"] as const;
type CommerceView = (typeof COMMERCE_VIEWS)[number];

export function commerceHref(placeId: string, view: CommerceView): string {
  return `${placeHref(placeId, "payments")}/${view}`;
}

/** Settings' sub-pages (the web's SETTINGS_VIEWS, MESITA-7660): Team, who
 *  runs the place, and Place, its owner's Transfer and Remove. */
export const SETTINGS_VIEWS = ["team", "place"] as const;
export type SettingsView = (typeof SETTINGS_VIEWS)[number];

export function settingsHref(placeId: string, view: SettingsView): string {
  return `${placeHref(placeId, "settings")}/${view}`;
}

/** Prepaid's address (the web's prepaidHref, MESITA-8091): Payments' `manage`. */
export function prepaidHref(placeId: string): string {
  return commerceHref(placeId, "manage");
}

/** Loyalty's sub-pages (the web's REWARDS_VIEWS, MESITA-7708, MESITA-8038):
 *  Preview, the card as a guest sees it; Stamps, at `card`: its switch,
 *  numbers, settings and members; Notifications, one line to the card's
 *  holders, behind the flag `place_notices` (MESITA-8067); and QR, the sheet a place prints.
 *  `/rewards` alone opens Stamps. A page of its own, apart from Prepaid
 *  (MESITA-8091), there only while the Rewards capability is on. */
export const REWARDS_VIEWS = ["preview", "card", "notifications", "qr"] as const;
export type RewardsView = (typeof REWARDS_VIEWS)[number];

export function rewardsHref(placeId: string, view: RewardsView): string {
  return `${placeHref(placeId, "rewards")}/${view}`;
}

/** Admin's sub-pages, in the web's order (its ADMIN_VIEWS, MESITA-7260,
 *  MESITA-7564, MESITA-7689): States first, no Data. */
export const ADMIN_VIEWS = ["status", "lifecycle", "actions", "team", "scores", "rush", "sources"] as const;
export type AdminView = (typeof ADMIN_VIEWS)[number];

export function adminHref(placeId: string, view: AdminView): string {
  return `${placeHref(placeId, "admin")}/${view}`;
}

/** A business.mesita.ai address of one of Activity's sub-pages
 *  (`/places/<id>/activity/<tab>`, MESITA-7147), as the web named it before:
 *  `/places/<id>/<tab>`, the name the link reader knows. `/activity` alone is
 *  its first sub-page, and `/activity/rewards` is not the menu's Rewards. Any
 *  other address comes back as it is. */
export function flatActivityLink(address: string): string {
  return address.replace(/(\/places\/[^/?#]+)\/activity(?:\/([^/?#]*))?/, (_, place: string, tab?: string) => `${place}/${tab === "rewards" ? "reward-events" : tab || "customers"}`);
}

export function placeIdOf(pathname: string): string | null {
  const m = pathname.match(/^\/business\/place\/([^/]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export function tabOf(pathname: string): PlaceTab | null {
  const m = pathname.match(/^\/business\/place\/[^/]+\/([^/?#]+)/);
  return m && (PLACE_TABS as readonly string[]).includes(m[1]) ? (m[1] as PlaceTab) : null;
}

/** The signed-in account's face on the Account row (MESITA-6846): Google's
 *  photo, else the initials. */
type Face = { photo: string | null; initials: string };

/** `href` null: no place is chosen, so the row is drawn greyed and inert. */
export type MenuRow = { key: string; label: string; icon: IconName; href: string | null; active: boolean; dot?: string; badge?: string; live?: number; face?: Face };

type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

type Menu = { account: MenuRow; switcher: Switcher; rows: MenuRow[] };

/** Activity's sub-pages (the web's MONITOR_TABS): one menu row and one page
 *  (MESITA-7147); the bar in its header moves between them (MESITA-7676), and
 *  they share the period picker. */
// THE ORDER (Pato, 2026-12-27, MESITA-8087): Customers · Views · Reservations ·
// Prepayments · Injections · Bills · Gifts · Payouts.
const PERFORMANCE_TABS: readonly PlaceTab[] = ["customers", "views", "likes", "bookings", "vouchers", "past-bids", "advances", "bills", "reward-events", "gifts", "card-payments", "payouts"];

/** The pages that wait for the place to turn payments on for the first time
 *  (MESITA-7102, the web's PAYMENTS_LOCKED_TABS): Activity's Bids
 *  and money lists. Until then each stays a choice in Activity's bar with no
 *  mark (MESITA-7634), and the page shows one "Activate Payments first" panel
 *  (components/set-up-payments.tsx). Customers, Views,
 *  Reservations and Rewards are open from day one (Pato, 2026-12-17, MESITA-7223).
 *  One-way: Stripe or the credits going off later hides nothing. */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["vouchers", "past-bids", "advances", "bills", "gifts", "card-payments", "payouts"];

export function isPerformance(tab: PlaceTab | null): boolean {
  return tab !== null && PERFORMANCE_TABS.includes(tab);
}

/** The sub-pages Activity's bar offers (the web's place-sub-pages, MESITA-7586):
 *  every one from day one, locked or not; Bids and Funding with their flags; Likes is
 *  Views' own list (MESITA-7474), so no choice of its own; Card
 *  payments, reached by links only, while it is open. */
export function activityChoices(on: { bids: boolean; advances: boolean }, open: PlaceTab, capabilities: Capabilities = CAPABILITY_DEFAULTS): PlaceTab[] {
  // Bids after Vouchers, the web's tab row (Pato, 2026-12-21, MESITA-7644).
  // MESITA-7700: a sub-page whose capability is off is no choice, open or not.
  return PERFORMANCE_TABS.filter((k) => {
    if (!tabOn(k, capabilities)) return false;
    // MESITA-8036: Bids live inside Vouchers, and the card's stamps inside
    // Visits; the stamps keep a choice only where there are no bills.
    if (k === "past-bids") return false;
    if (k === "reward-events") return !tabOn("bills", capabilities);
    return k === open || (k !== "card-payments" && k !== "likes" && (k !== "advances" || on.advances));
  });
}

/** A seat's name in the menu (MESITA-6944): product words, English everywhere. */
export const ROLE_LABEL = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

export function menuOf(input: {
  pathname: string;
  placeId: string | null;
  place: { name: string | null; photo: string | null; role: "owner" | "editor" | "viewer" | null } | null;
  isStaff: boolean;
  /** The place's Stripe account cannot charge yet (MESITA-3384). */
  connectStripe: boolean;
  /** The unread credit line decision's words, or null (MESITA-5737). */
  creditDot: string | null;
  /** MESITA-6544: how many bids are live here now; 0 with bids off. */
  liveBids?: number;
  /** Payments were never turned on here: Payments wears the pink "Activate"
   *  pill (MESITA-6729). */
  locked?: boolean;
  /** The signed-in account's face for the Account row (MESITA-6846). */
  face?: Face;
  /** Its name on the Account row (the web's AccountSelector, MESITA-7466): Google's name, else the email. */
  person?: string | null;
  /** The person runs at least one place: with none chosen, the switcher
   *  says Choose a place, else Add your first place (MESITA-7465). */
  hasPlaces?: boolean;
  /** MESITA-7700: Premier and Payments have no row while their capability is
   *  off (Bids goes with its flag, which reads off without Payments). */
  capabilities?: Capabilities;
}): Menu {
  const { pathname, placeId, place, isStaff } = input;
  const capabilities = input.capabilities ?? CAPABILITY_DEFAULTS;
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const account: MenuRow = { key: "account", label: input.person || "Account", icon: "circle-user", href: ACCOUNT, active: pathname === ACCOUNT, ...(input.face ? { face: input.face } : {}) };
  // Your role under the place, except your own (the web's capsule).
  const role = place?.role ? (place.role === "owner" ? null : ROLE_LABEL[place.role]) : isStaff ? "Mesita staff" : null;
  const choose = isStaff || input.hasPlaces === true;
  const switcher: Switcher = {
    // With no place: Mesita staff and people who run one choose on Places;
    // anyone else adds their first (MESITA-7465).
    href: placeId || choose ? PLACES : ADD_PLACE,
    active: pathname === PLACES || pathname === ADD_PLACE || pathname.startsWith("/business/claim/"),
    name: placeId ? place?.name || "Place" : choose ? "Choose a place" : "Add your first place",
    photo: placeId ? (place?.photo ?? null) : null,
    role: placeId ? role : null,
    hasPlace: placeId !== null,
  };
  const tab = (key: PlaceTab): MenuRow => {
    const { label, icon } = TAB_META[key];
    const href = placeId ? placeHref(placeId, key) : null;
    return { key, label, icon, href, active: href ? under(href) : false };
  };
  const lit = (key: PlaceTab, also: readonly PlaceTab[]): MenuRow => ({
    ...tab(key),
    active: placeId !== null && also.some((k) => under(placeHref(placeId, k))),
  });
  // Every row of a place page goes through its capability (MESITA-7723): none
  // reads a switch itself, so a row cannot forget it.
  const paymentsOn = tabOn("payments", capabilities);
  const row = (key: PlaceTab, extra: Partial<MenuRow> = {}): MenuRow[] => (tabOn(key, capabilities) ? [{ ...tab(key), ...extra }] : []);
  // MESITA-8091 (the web's rule): what the place sells ahead is Prepaid's, a
  // row of its own at Payments' `manage` address: Prepaid is lit there,
  // Business is not, and Business opens on Account.
  const onPrepaid = paymentsOn && placeId !== null && under(prepaidHref(placeId));
  const businessLit = lit(paymentsOn ? "payments" : "settings", ["payments", "premier", "settings", "team", "general"]);
  const business: MenuRow = { ...businessLit, href: paymentsOn && placeId !== null ? commerceHref(placeId, "setup") : businessLit.href, active: businessLit.active && !onPrepaid };
  return {
    account,
    switcher,
    // The web's twin, one list with no titles (Pato, 2026-12-16, MESITA-7177):
    // Activity, one row lit on all of its sub-pages (MESITA-7147); then Profile · Prepaid · (Loyalty, with Rewards on) · Business · Card · Admin.
    rows: [
      // Activity opens on its first sub-page, Customers, open from day one;
      // while a bid is live, on Bids, since a bid lives minutes (MESITA-7738).
      // The row wears their count, never a padlock (Pato, 2026-12-21,
      // MESITA-7635).
      { ...lit(input.liveBids ? "vouchers" : "customers", PERFORMANCE_TABS), key: "activity", ...ACTIVITY_META, live: input.liveBids ?? 0 },
      ...row("profile"),
      // THE ORDER (Pato, 2026-12-27, MESITA-8091): Activity · Profile ·
      // Prepaid · Business · Card, and Loyalty after Prepaid where Rewards is on.
      // Prepaid: what guests can buy ahead, while Payments is on.
      ...(paymentsOn ? [{ key: "prepaid", ...PREPAID_META, href: placeId !== null ? prepaidHref(placeId) : null, active: onPrepaid }] : []),
      // Loyalty, the guests' visits card (MESITA-7708): a page of its own,
      // while Mesita's Rewards switch is on or at a test place.
      ...row("rewards"),
      // One Payments row, onboarded or not (MESITA-6371). A credit decision's
      // dot first, then the pink "Activate" pill while the place is not
      // activated (MESITA-6729), then Connect Stripe's dot.
      // Business is one row (MESITA-8037): Payments' pages, Premier and
      // Settings (its old Team and General addresses too), lit on all of them.
      // With Payments off it opens Settings.
      { ...business, ...(paymentsOn ? {} : { label: TAB_META.payments.label, icon: TAB_META.payments.icon }), key: "payments", ...(paymentsOn ? (input.creditDot ? { dot: input.creditDot } : input.locked ? { badge: "Activate" } : input.connectStripe ? { dot: "Connect Stripe" } : {}) : {}) },
      // Card (MESITA-7758): its page says it is not available yet.
      ...row("card"),
      ...(isStaff ? row("admin") : []),
    ],
  };
}

/** Initials for a face with no photo: the first letters of the Google name's
 *  first two words, else the email's first letter. */
export function initialsOf(name: string | null, email: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (email ?? "").trim().charAt(0).toUpperCase() || "?";
}

/** The top bar's title (the web's PhoneTop): the place's name on its own
 *  pages, since the wine header under it names the page. */
export function titleOf(pathname: string, menu: Menu): string {
  if (menu.switcher.active) return "Places";
  if (menu.account.active) return "Account";
  return placeIdOf(pathname) ? menu.switcher.name : "Mesita";
}

/** The menu button's dot: live bids first, then a row's own news. */
export function newsOf(menu: Menu): string | null {
  const live = menu.rows.find((r) => r.live)?.live;
  if (live) return `${live} live ${live === 1 ? "bid" : "bids"}`;
  return menu.rows.find((r) => r.dot)?.dot ?? null;
}
