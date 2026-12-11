import type { IconName } from "@/components/icon";

// THE MENU (docs/mobile-app/business-side.md): the web's BusinessShell `menu()`, row for row
// (apps/web-business/src/components/shell/BusinessShell.tsx and
// place-tab-meta.ts). Names stay English, as on the web; the icons are the
// app's lucide twins of the web's Phosphor ones.

/** The place pages. The web's /money is `card-payments` here: the page's own name. */
export const PLACE_TABS = [
  "inbox",
  "customers",
  "views",
  "visits",
  "vouchers",
  "bids",
  "gifts",
  "card-payments",
  "payouts",
  "profile",
  "premier",
  "payments",
  "general",
  "all",
  "admin",
] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** Each page's name and icon. `line` is its key in the `tabs` catalog. */
export const TAB_META: Record<PlaceTab, { label: string; icon: IconName; line: string }> = {
  // MESITA-6735 (the web's MESITA-6731): where a place opens.
  inbox: { label: "Inbox", icon: "inbox", line: "inbox" },
  customers: { label: "Customers", icon: "users", line: "customers" },
  views: { label: "Views", icon: "eye", line: "views" },
  visits: { label: "Visits", icon: "receipt", line: "visits" },
  vouchers: { label: "Vouchers", icon: "ticket", line: "vouchers" },
  // MESITA-6544: the web's HandCoinsIcon, behind the `bids` flag.
  bids: { label: "Bids", icon: "hand-coins", line: "bids" },
  gifts: { label: "Gifts", icon: "gift", line: "gifts" },
  "card-payments": { label: "Card payments", icon: "card", line: "money" },
  payouts: { label: "Payouts", icon: "landmark", line: "payouts" },
  profile: { label: "Profile", icon: "store", line: "profile" },
  premier: { label: "Premier", icon: "megaphone", line: "premier" },
  payments: { label: "Payments", icon: "tag", line: "payments" },
  general: { label: "General", icon: "settings", line: "general" },
  all: { label: "All", icon: "circle-ellipsis", line: "all" },
  admin: { label: "Admin", icon: "shield-check", line: "admin" },
};

export const PLACES = "/business/places";
export const ADD_PLACE = "/business/add";
export const ACCOUNT = "/business/account";
export const GOOGLE = "/business/google";

export function placeHref(placeId: string, tab: PlaceTab): string {
  return `/business/place/${encodeURIComponent(placeId)}/${tab}`;
}

export function claimHref(placeId: string): string {
  return `/business/claim/${encodeURIComponent(placeId)}`;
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

/** `href` null: no place is chosen, so the row is drawn greyed and inert. */
export type MenuRow = { key: string; label: string; icon: IconName; href: string | null; active: boolean; dot?: string; badge?: string; badgeTone?: "green" | "blue" };

export type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

export type Menu = { account: MenuRow; switcher: Switcher; add: MenuRow; rows: MenuRow[] };

/** The Analytics pages (the web's MONITOR_TABS, MESITA-6731): one menu row
 *  lights on all of them, and a pill strip moves between them. */
export const ANALYTICS_TABS: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "bids", "gifts", "card-payments", "payouts"];

/** The strip's pills, in order: Card payments has none (links reach it), Bids only with its flag. */
export function analyticsStrip(bidsOn: boolean): PlaceTab[] {
  return ANALYTICS_TABS.filter((k) => k !== "card-payments" && (k !== "bids" || bidsOn));
}

/** The Analytics pages that need payments on (MESITA-6729, the web's
 *  PAYMENTS_LOCKED_TABS): a lock on their pill and one "Set up payments"
 *  panel in place of the page until Stripe charges and the Credit Account is
 *  signed. Customers and Views open on day one. */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["visits", "vouchers", "bids", "gifts", "card-payments", "payouts"];

/** The web's paymentsOn: Stripe charges and the Credit Account is signed; an
 *  unread step counts as on, so a failed read never locks an owner out. */
export function paymentsOn(o: { stripe_ready: boolean | null; credit_account_signed: boolean | null }): boolean {
  return o.stripe_ready !== false && o.credit_account_signed !== false;
}

export function isAnalytics(tab: PlaceTab | null): boolean {
  return tab !== null && ANALYTICS_TABS.includes(tab);
}

/** General lights on its own page and on All, which it opens. */
const UNDER_GENERAL: readonly PlaceTab[] = ["general", "all"];

export function menuOf(input: {
  pathname: string;
  placeId: string | null;
  place: { name: string | null; photo: string | null; role: "owner" | "editor" | null } | null;
  isStaff: boolean;
  /** The place's Stripe account cannot charge yet (MESITA-3384). */
  connectStripe: boolean;
  /** The unread credit line decision's words, or null (MESITA-5737). */
  creditDot: string | null;
  /** MESITA-6544: the `bids` flag, and how many bids are live here now. */
  bidsOn?: boolean;
  liveBids?: number;
  /** MESITA-6729: the payments onboarding is unfinished: Payments wears a
   *  blue "Complete" box until it is. */
  complete?: boolean;
}): Menu {
  const { pathname, placeId, place, isStaff } = input;
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const account: MenuRow = { key: "account", label: "Account", icon: "circle-user", href: ACCOUNT, active: pathname === ACCOUNT };
  const role = place?.role === "owner" ? "Owner" : place?.role === "editor" ? "Editor" : isStaff ? "Mesita staff" : null;
  const switcher: Switcher = {
    href: PLACES,
    active: pathname === PLACES || pathname === ADD_PLACE || pathname.startsWith("/business/claim/"),
    name: placeId ? place?.name || "Place" : "Choose a place",
    photo: placeId ? (place?.photo ?? null) : null,
    role: placeId ? role : null,
    hasPlace: placeId !== null,
  };
  const add: MenuRow = { key: "add", label: "Add a place", icon: "plus", href: ADD_PLACE, active: pathname === ADD_PLACE };
  const tab = (key: PlaceTab): MenuRow => {
    const { label, icon } = TAB_META[key];
    const href = placeId ? placeHref(placeId, key) : null;
    return { key, label, icon, href, active: href ? under(href) : false };
  };
  const dot = input.creditDot ?? (input.connectStripe ? "Connect Stripe" : null);
  const withDot = (row: MenuRow): MenuRow => (dot ? { ...row, dot } : row);
  return {
    account,
    switcher,
    add,
    // Pato 2026-12-11 (MESITA-6731, the phone's MESITA-6735): "Inbox,
    // Analytics, Profile, Premier, Payments, General and Admin". No group
    // labels.
    rows: [
      // Inbox first, where a place opens; live bids wear their box here.
      { ...tab("inbox"), ...(input.bidsOn && (input.liveBids ?? 0) > 0 ? { badge: `${input.liveBids} live` } : {}) },
      // Analytics: the old Monitor pages as one row, opening Customers.
      {
        key: "analytics",
        label: "Analytics",
        icon: "chart-column",
        href: placeId ? placeHref(placeId, "customers") : null,
        active: placeId !== null && ANALYTICS_TABS.some((k) => under(placeHref(placeId, k))),
      },
      tab("profile"),
      tab("premier"),
      // One Payments row, onboarded or not (MESITA-6371, the web's
      // MESITA-6353): the page shows the steps until the place is onboarded.
      // While the payments onboarding is unfinished it wears a blue
      // "Complete" box instead (MESITA-6729), so the next step is obvious.
      input.complete && !input.creditDot ? { ...tab("payments"), badge: "Complete", badgeTone: "blue" } : withDot(tab("payments")),
      { ...tab("general"), active: placeId !== null && UNDER_GENERAL.some((k) => under(placeHref(placeId, k))) },
      ...(isStaff ? [tab("admin")] : []),
    ],
  };
}

/** The top bar's title: the web's PhoneTop rule. */
export function titleOf(pathname: string, menu: Menu): string {
  if (menu.switcher.active || menu.add.active) return "Places";
  if (menu.account.active) return "Account";
  const tab = tabOf(pathname);
  if (isAnalytics(tab)) return "Analytics";
  if (tab) return TAB_META[tab].label;
  if (placeIdOf(pathname)) return menu.switcher.name;
  return "Mesita";
}

/** The first row's news, for the menu button's dot. */
export function newsOf(menu: Menu): string | null {
  return menu.rows.find((r) => r.dot)?.dot ?? null;
}
