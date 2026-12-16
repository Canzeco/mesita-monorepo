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
  "visits",
  "vouchers",
  "past-bids",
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
  // Activity's Bids: the past ones and the numbers (MESITA-6782).
  "past-bids": { label: "Bids", icon: "hand-coins", line: "past-bids" },
  gifts: { label: "Gifts", icon: "gift", line: "gifts" },
  "card-payments": { label: "Card payments", icon: "card", line: "money" },
  payouts: { label: "Payouts", icon: "landmark", line: "payouts" },
  profile: { label: "Profile", icon: "store", line: "profile" },
  premier: { label: "Premier", icon: "megaphone", line: "premier" },
  payments: { label: "Commerce", icon: "dollar-sign", line: "payments" },
  general: { label: "General", icon: "settings", line: "general" },
  all: { label: "All", icon: "circle-ellipsis", line: "all" },
  admin: { label: "Admin", icon: "shield-check", line: "admin" },
};

/** Activity, the one menu row and page title over PERFORMANCE_TABS (MESITA-7147). */
export const ACTIVITY_META: { label: string; icon: IconName } = { label: "Activity", icon: "chart-column" };

export const PLACES = "/business/places";
export const ADD_PLACE = "/business/add";
export const ACCOUNT = "/business/account";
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
export type MenuRow = { key: string; label: string; icon: IconName; href: string | null; active: boolean; dot?: string; badge?: string; live?: number; locked?: boolean; face?: Face };

/** A titled group of rows; `label` null: the rows above it (live Bids, Activity). */
export type MenuSection = { key: string; label: string | null; rows: MenuRow[] };

export type Switcher = { href: string; active: boolean; name: string; photo: string | null; role: string | null; hasPlace: boolean };

export type Menu = { account: MenuRow; switcher: Switcher; add: MenuRow; sections: MenuSection[] };

/** Activity's sub-pages (the web's MONITOR_TABS): one menu row and one page
 *  (MESITA-7147); the select under its header moves between them, and they
 *  share the period picker. */
export const PERFORMANCE_TABS: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "past-bids", "gifts", "card-payments", "payouts"];

/** The pages locked until the place turns payments on for the first time
 *  (MESITA-7102, the web's PAYMENTS_LOCKED_TABS): all of Activity, and the
 *  live bids. Their menu rows (one for Activity) wear a padlock and each page
 *  shows one "Set up
 *  payments" panel in place of the page. One-way: Stripe or the credits going
 *  off later hides nothing. */
export const PAYMENTS_LOCKED_TABS: readonly PlaceTab[] = ["bids", ...PERFORMANCE_TABS];

export function isPerformance(tab: PlaceTab | null): boolean {
  return tab !== null && PERFORMANCE_TABS.includes(tab);
}

/** The sub-pages Activity's select offers (the web's ActivityTabs): past Bids
 *  with its flag; Card payments, reached by links only, while it is open. */
export function activityChoices(bidsOn: boolean, open: PlaceTab): PlaceTab[] {
  return PERFORMANCE_TABS.filter((k) => k === open || (k !== "card-payments" && (k !== "past-bids" || bidsOn)));
}

/** General lights on its own page and on All, which it opens. */
const UNDER_GENERAL: readonly PlaceTab[] = ["general", "all"];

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
  /** Payments were never turned on here: Payments wears a blue "Complete"
   *  box (MESITA-6729) and Activity a padlock (MESITA-7102). */
  locked?: boolean;
  /** The signed-in account's face for the Account row (MESITA-6846). */
  face?: Face;
}): Menu {
  const { pathname, placeId, place, isStaff } = input;
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const account: MenuRow = { key: "account", label: "Account", icon: "circle-user", href: ACCOUNT, active: pathname === ACCOUNT, ...(input.face ? { face: input.face } : {}) };
  const role = place?.role ? ROLE_LABEL[place.role] : isStaff ? "Mesita staff" : null;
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
    // The web's twin: live Bids, with its flag, then Activity, one row lit on
    // all of its sub-pages (Pato, 2026-12-16, MESITA-7147), with no title over
    // them; then Manage: Profile · Premier · Payments · General · Admin.
    sections: [
      {
        key: "records",
        label: null,
        rows: [
          ...(input.bidsOn ? [{ ...tab("bids"), live: input.liveBids ?? 0 }] : []),
          { ...lit("customers", PERFORMANCE_TABS), key: "activity", ...ACTIVITY_META },
        ],
      },
      {
        key: "manage",
        label: "Manage",
        rows: [
          tab("profile"),
          tab("premier"),
          // One Payments row, onboarded or not (MESITA-6371). A credit decision's
          // dot first, then the blue "Complete" box while the payments onboarding
          // is unfinished (MESITA-6729), then Connect Stripe's dot.
          {
            ...tab("payments"),
            ...(input.creditDot ? { dot: input.creditDot } : input.locked ? { badge: "Complete" } : input.connectStripe ? { dot: "Connect Stripe" } : {}),
          },
          lit("general", UNDER_GENERAL),
          ...(isStaff ? [tab("admin")] : []),
        ],
      },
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
  const rows = menu.sections.flatMap((s) => s.rows);
  const live = rows.find((r) => r.live)?.live;
  if (live) return `${live} live ${live === 1 ? "bid" : "bids"}`;
  return rows.find((r) => r.dot)?.dot ?? null;
}
