import type { IconName } from "@/components/icon";

// THE MENU (docs/mobile-app/business-side.md): the web's BusinessShell `menu()`, row for row
// (apps/web-business/src/components/shell/BusinessShell.tsx and
// place-tab-meta.ts). Names stay English, as on the web; the icons are the
// app's lucide twins of the web's Phosphor ones.

/** The place pages. The web's /money is `card-payments` here: the page's own name. */
export const PLACE_TABS = [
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
export type MenuRow = { key: string; label: string; icon: IconName; href: string | null; active: boolean; dot?: string; badge?: string };

export type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

export type Menu = { account: MenuRow; switcher: Switcher; add: MenuRow; monitor: MenuRow[]; manage: MenuRow[] };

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
    // Bids after Vouchers (MESITA-6544), only with its flag; "N live" in green.
    monitor: [
      tab("customers"),
      tab("views"),
      tab("visits"),
      tab("vouchers"),
      ...(input.bidsOn ? [{ ...tab("bids"), ...((input.liveBids ?? 0) > 0 ? { badge: `${input.liveBids} live` } : {}) }] : []),
      tab("gifts"),
      tab("payouts"),
    ],
    manage: [
      tab("profile"),
      tab("premier"),
      // One Payments row, onboarded or not (MESITA-6371, the web's
      // MESITA-6353): the page shows the steps until the place is onboarded.
      withDot(tab("payments")),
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
  if (tab) return TAB_META[tab].label;
  if (placeIdOf(pathname)) return menu.switcher.name;
  return "Mesita";
}

/** The first row's news, for the menu button's dot. */
export function newsOf(menu: Menu): string | null {
  return [...menu.manage, ...menu.monitor].find((r) => r.dot)?.dot ?? null;
}
