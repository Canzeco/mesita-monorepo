import type { IconName } from "@/components/icon";

// THE MENU (docs/mobile-app/business-side.md): the web's BusinessShell `menu()`, row for row
// (apps/web-business/src/components/shell/BusinessShell.tsx and
// place-tab-meta.ts). Names stay English, as on the web; the icons are the
// app's lucide twins of the web's Phosphor ones.

/** The place pages. The web's /money is `card-payments` here: the page's own name. */
export const PLACE_TABS = [
  "bids",
  "customers",
  "views",
  "likes",
  "bookings",
  "visits",
  "vouchers",
  "past-bids",
  "gifts",
  "card-payments",
  "payouts",
  "profile",
  "premier",
  "payments",
  // Settings (MESITA-7660): Team and Place, its sub-pages (SETTINGS_VIEWS).
  "settings",
  // Old addresses, kept for old links: each opens Settings › Team. Team was
  // its own page (MESITA-7554), and General before it (MESITA-7443).
  "team",
  "general",
  "admin",
] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** Capabilities (MESITA-7700, the web's lib/routes): Mesita's four global
 *  switches, as business-identity-get answers them. Off hides the whole
 *  product: no row, no sub-page, and its address opens the place's first page. */
export type Capabilities = { reservations: boolean; payments: boolean; card: boolean; premier: boolean; rewards: boolean };

/** Mesita with no switch touched: what an unread identity means. */
export const CAPABILITY_DEFAULTS: Capabilities = { reservations: true, payments: true, card: false, premier: true, rewards: false };

/** The capability each place page belongs to (the web's TAB_CAPABILITY); a
 *  page not here belongs to none. Customers and Engagement stay, without
 *  their money figures. */
const TAB_CAPABILITY: Partial<Record<PlaceTab, keyof Capabilities>> = {
  bids: "payments",
  visits: "payments",
  vouchers: "payments",
  "past-bids": "payments",
  gifts: "payments",
  "card-payments": "payments",
  payouts: "payments",
  payments: "payments",
  bookings: "reservations",
  premier: "premier",
};

/** Whether a place page exists with these capabilities. */
export function tabOn(tab: PlaceTab, capabilities: Capabilities): boolean {
  const needs = TAB_CAPABILITY[tab];
  return !needs || capabilities[needs];
}

/** Each page's name and icon. `line` is its key in the `tabs` catalog. */
export const TAB_META: Record<PlaceTab, { label: string; icon: IconName; line: string }> = {
  customers: { label: "Customers", icon: "users", line: "customers" },
  // Engagement (the web's common.label.engagement).
  views: { label: "Engagement", icon: "eye", line: "views" },
  // Apart from Views (Pato, MESITA-7262).
  likes: { label: "Likes", icon: "heart", line: "likes" },
  // Activity's Reservations: the tables guests booked through Mesita (MESITA-7413).
  bookings: { label: "Reservations", icon: "calendar-check", line: "bookings" },
  visits: { label: "Visits", icon: "receipt", line: "visits" },
  vouchers: { label: "Vouchers", icon: "ticket", line: "vouchers" },
  // MESITA-6544: the web's HandCoinsIcon, behind the `bids` flag.
  bids: { label: "Bids", icon: "hand-coins", line: "bids" },
  // Activity's Bids: the past ones and the numbers (MESITA-6782).
  "past-bids": { label: "Bids", icon: "hand-coins", line: "past-bids" },
  gifts: { label: "Gifts", icon: "gift", line: "gifts" },
  "card-payments": { label: "Card payments", icon: "card", line: "money" },
  payouts: { label: "Payouts", icon: "landmark", line: "payouts" },
  profile: { label: "Profile", icon: "store", line: "profile" },
  premier: { label: "Premier", icon: "megaphone", line: "premier" },
  // Payments (Pato, 2026-12-22, MESITA-7711; it read Commerce since MESITA-7111).
  payments: { label: "Payments", icon: "dollar-sign", line: "payments" },
  // The place's team (MESITA-7554) and, for its owner, Transfer and Remove (MESITA-7660).
  settings: { label: "Settings", icon: "settings", line: "settings" },
  team: { label: "Settings", icon: "settings", line: "settings" },
  general: { label: "Settings", icon: "settings", line: "settings" },
  admin: { label: "Admin", icon: "shield-check", line: "admin" },
};

/** Activity, the one menu row and page title over PERFORMANCE_TABS (MESITA-7147). */
export const ACTIVITY_META: { label: string; icon: IconName } = { label: "Activity", icon: "chart-column" };

export const PLACES = "/business/places";
export const ADD_PLACE = "/business/add";
const ACCOUNT = "/business/account";
export const GOOGLE = "/business/google";

export function placeHref(placeId: string, tab: PlaceTab): string {
  return `/business/place/${encodeURIComponent(placeId)}/${tab}`;
}

/** The place with no page named: its route opens the first page it has
 *  (homeTab). */
export function placeRoot(placeId: string): string {
  return `/business/place/${encodeURIComponent(placeId)}`;
}

/** Where a place opens (MESITA-6782, the web's placeHomeHref): its live
 *  bids, or Activity › Customers while the `bids` flag is off. */
export function homeTab(bidsOn: boolean): PlaceTab {
  return bidsOn ? "bids" : "customers";
}

export function claimHref(placeId: string): string {
  return `/business/claim/${encodeURIComponent(placeId)}`;
}

/** A team invite's join link (the web's /join/<id>, MESITA-6944). */
export function joinHref(inviteId: string): string {
  return `/business/join/${encodeURIComponent(inviteId)}`;
}

/** Commerce's sub-pages (the web's COMMERCE_VIEWS, MESITA-7230): Account,
 *  Payments, Google (MESITA-7684: the web's page; the phone opens Commerce
 *  for it until its own page is built), and the page that ends the account. */
export const COMMERCE_VIEWS = ["setup", "manage", "google", "terminate"] as const;
export type CommerceView = (typeof COMMERCE_VIEWS)[number];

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
 *  its first sub-page. Any other address comes back as it is. */
export function flatActivityLink(address: string): string {
  return address.replace(/(\/places\/[^/?#]+)\/activity(?:\/([^/?#]*))?/, (_, place: string, tab?: string) => `${place}/${tab || "customers"}`);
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
export type Face = { photo: string | null; initials: string };

/** `href` null: no place is chosen, so the row is drawn greyed and inert. */
export type MenuRow = { key: string; label: string; icon: IconName; href: string | null; active: boolean; /** A second, grey line: what the page holds. */ sub?: string; dot?: string; badge?: string; live?: number; locked?: boolean; face?: Face };

export type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

export type Menu = { account: MenuRow; switcher: Switcher; add: MenuRow; rows: MenuRow[] };

/** Activity's sub-pages (the web's MONITOR_TABS): one menu row and one page
 *  (MESITA-7147); the select under its header moves between them, and they
 *  share the period picker. */
const PERFORMANCE_TABS: readonly PlaceTab[] = ["customers", "views", "likes", "bookings", "visits", "vouchers", "past-bids", "gifts", "card-payments", "payouts"];

/** The pages that wait for the place to turn payments on for the first time
 *  (MESITA-7102, the web's PAYMENTS_LOCKED_TABS): the live bids and
 *  Activity's money lists. Until then each stays in Activity's select with
 *  a padlock word, as the web's pills wear a padlock (MESITA-7228), and the
 *  page shows one "Set up Commerce" panel. Customers, Engagement and
 *  Reservations are open from day one (Pato, 2026-12-17, MESITA-7223).
 *  One-way: Stripe or the credits going off later hides nothing. */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["bids", "visits", "vouchers", "past-bids", "gifts", "card-payments", "payouts"];

export function isPerformance(tab: PlaceTab | null): boolean {
  return tab !== null && PERFORMANCE_TABS.includes(tab);
}

/** The sub-pages Activity's bar offers (the web's place-sub-pages, MESITA-7586):
 *  every one from day one, locked or not; past Bids with its flag; Likes is
 *  Engagement's own list (MESITA-7474), so no choice of its own; Card
 *  payments, reached by links only, while it is open. */
export function activityChoices(bidsOn: boolean, open: PlaceTab, capabilities: Capabilities = CAPABILITY_DEFAULTS): PlaceTab[] {
  // Bids after Vouchers, the web's tab row (Pato, 2026-12-21, MESITA-7644).
  // MESITA-7700: a sub-page whose capability is off is no choice, open or not.
  return PERFORMANCE_TABS.filter((k) => tabOn(k, capabilities) && (k === open || (k !== "card-payments" && k !== "likes" && (k !== "past-bids" || bidsOn))));
}

/** A locked page waits for payments to be turned on (PAYMENTS_LOCKED_TABS). */
export function isLocked(tab: PlaceTab, locked: boolean): boolean {
  return locked && PAYMENTS_LOCKED_TABS.includes(tab);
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
  /** MESITA-6544: the `bids` flag, and how many bids are live here now. */
  bidsOn?: boolean;
  liveBids?: number;
  /** Payments were never turned on here: Payments wears the pink "Activate"
   *  pill (MESITA-6729) and Bids a padlock (MESITA-7102). */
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
  const add: MenuRow = { key: "add", label: "Add a place", icon: "plus", href: ADD_PLACE, active: pathname === ADD_PLACE };
  const tab = (key: PlaceTab): MenuRow => {
    const { label, icon } = TAB_META[key];
    const href = placeId ? placeHref(placeId, key) : null;
    return { key, label, icon, href, active: href ? under(href) : false, ...(input.locked && PAYMENTS_LOCKED_TABS.includes(key) ? { locked: true } : {}) };
  };
  const lit = (key: PlaceTab, also: readonly PlaceTab[]): MenuRow => ({
    ...tab(key),
    active: placeId !== null && also.some((k) => under(placeHref(placeId, k))),
  });
  return {
    account,
    switcher,
    add,
    // The web's twin, one list with no titles (Pato, 2026-12-16, MESITA-7177):
    // live Bids, with its flag; Activity, one row lit on all of its sub-pages
    // (MESITA-7147); then Profile · Payments · Premier · Settings · Admin.
    rows: [
      ...(input.bidsOn ? [{ ...tab("bids"), live: input.liveBids ?? 0 }] : []),
      // Activity opens on its first sub-page, Customers, open from day one
      // (Bids sits after Vouchers since MESITA-7644). The row itself never
      // wears a padlock; only its money lists do (Pato, 2026-12-21, MESITA-7635).
      { ...lit("customers", PERFORMANCE_TABS), key: "activity", ...ACTIVITY_META, locked: undefined },
      tab("profile"),
      // THE ORDER (Pato, 2026-12-22, MESITA-7711): Activity · Profile ·
      // Rewards · Payments · Card · Premier · Settings.
      // REWARDS goes here, before Payments, when its page exists: a row that
      // reads `capabilities.rewards` (off today, and no route yet, so no row).
      // One Payments row, onboarded or not (MESITA-6371). A credit decision's
      // dot first, then the pink "Activate" pill while the place is not
      // activated (MESITA-6729), then Connect Stripe's dot.
      ...(capabilities.payments
        ? [
            {
              ...tab("payments"),
              ...(input.creditDot ? { dot: input.creditDot } : input.locked ? { badge: "Activate" } : input.connectStripe ? { dot: "Connect Stripe" } : {}),
            },
          ]
        : []),
      // CARD goes here, after Payments, when its page exists: a row that
      // reads `capabilities.card` (off today, and no route yet, so no row).
      ...(capabilities.premier ? [tab("premier")] : []),
      // Settings (MESITA-7660): the team and, for its owner, Place; its old
      // Team and General addresses light it too.
      lit("settings", ["settings", "team", "general"]),
      ...(isStaff ? [tab("admin")] : []),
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
  if (menu.switcher.active || menu.add.active) return "Places";
  if (menu.account.active) return "Account";
  return placeIdOf(pathname) ? menu.switcher.name : "Mesita";
}

/** The menu button's dot: live bids first, then a row's own news. */
export function newsOf(menu: Menu): string | null {
  const live = menu.rows.find((r) => r.live)?.live;
  if (live) return `${live} live ${live === 1 ? "bid" : "bids"}`;
  return menu.rows.find((r) => r.dot)?.dot ?? null;
}
