// THE ROUTE MAP: the only place a live consumer address is written.
//
// Every link is built from it with `href()` (./href.ts). Every address that
// no longer renders a page is a row in ../legacy-redirects.ts, never here. The
// bar, Back, the panels, the loading frames, the edge wall and the mobile tab
// bar (scripts/sync-brand-mobile.ts parses `ConsumerTab` below) all read it.
//
// ADD AN ADDRESS: 1) the page folder under src/app/(shell); 2) its row below
// (pattern, lit tab, kind, Back parent, bar); 3) OPEN_ROUTES if a visitor
// without an account may open it; 4) apps/mobile-consumer/src/features/auth/
// links.ts if the phone has a native twin.
// RENAME AN ADDRESS: the four steps above, then 5) a row in legacy-redirects.ts
// from the old address (308 when the new address is final; 307 when it will
// move again, or when a bare address forwards to its default chip); 6) re-point
// any redirect row that landed on the old address, so no chain passes two hops.
//
// THE WORDS. tab: one of the bar's five. page: pushed over the screen it was
// opened from; it has Back. panel: slides over the page under it (an @modal
// intercept with a full-page twin). door: an address that only forwards.
// chip: a filter of one page with its own address. bill: what the guest is
// paying at the table. ticket: a finished money movement, under Me › Tickets.
// An address says what the thing is; `parent` says where Back lands.
//
//   label     tab key    tab address                     nav_tab_tap value
//   Home      home       /home/nearby (rolled, below)    "Home"
//   Search    search     /search                         "Search"
//   Pay       pay        /wallet                         "Pay"
//   Bookings  bookings   /reservations/upcoming          "Bookings"
//   Me        me         /me (/sign while anonymous)     "Me"

/** The bar's tabs, in order. Keep this a literal union on one declaration:
 *  scripts/sync-brand-mobile.ts reads it with a regex. */
export type ConsumerTab = "home" | "search" | "pay" | "bookings" | "me";

/** How a screen arrives: a bar `tab`, a pushed `page`, a `panel` over the
 *  page under it, or a `door` that only forwards. */
export type RouteKind = "tab" | "page" | "panel" | "door";

type RouteRow<P extends string = string> = {
  /** Segments; `:name` takes any one segment. */
  pattern: P;
  tab: ConsumerTab;
  kind: RouteKind;
  /** The row Back lands on when nothing of ours is under this screen. */
  parent: string | null;
  /** Does the bottom bar show? */
  bar: boolean;
};

const row = <P extends string>(
  pattern: P,
  tab: ConsumerTab,
  kind: RouteKind,
  parent: string | null,
  bar = true,
): RouteRow<P> => ({ pattern, tab, kind, parent, bar });

export const ROUTE_MAP = {
  // Home's three tabs. A "go Home" rolls one (rollHomePath).
  home: row("/home/nearby", "home", "tab", null),
  homePopular: row("/home/popular", "home", "tab", null),
  homeSocial: row("/home/social", "home", "tab", null),
  // A member's card; the event names them (place, kind, at).
  homeSocialPerson: row("/home/social/person", "home", "page", "homeSocial", false),
  search: row("/search", "search", "tab", null),
  searchAdd: row("/search/add", "search", "page", "search", false),
  searchGenerate: row("/search/generate", "search", "page", "search", false),
  // Stripe returns here after paying to add a place: ?place_create=<row_id>,
  // &cancel=1 when the guest backed out.
  searchAddDone: row("/search/add/done", "search", "page", "searchAdd", false),
  place: row("/place/:id", "home", "panel", "home", false),
  // A Google place with no Mesita row yet, generated on open.
  placeGoogle: row("/place/google/:gid", "home", "panel", "home", false),
  placeReserve: row("/place/:id/reserve", "home", "page", "place", false),
  placeOffers: row("/place/:id/offers", "home", "page", "place", false),
  placeContact: row("/place/:id/contact", "home", "page", "place", false),
  placeReport: row("/place/:id/report", "home", "page", "place", false),
  placeUpgrade: row("/place/:id/upgrade", "home", "page", "place", false),
  // One stored menu file; menuId is its index in products.menu.
  placeMenu: row("/place/:id/menu/:menuId", "home", "page", "place", false),
  // Reached from a place and from Bookings; Back lands on Bookings.
  reservation: row("/reservation/:id", "bookings", "panel", "reservationsUpcoming"),
  reservationReschedule: row(
    "/reservation/:id/reschedule",
    "bookings",
    "page",
    "reservation",
    false,
  ),
  visit: row("/me/tickets/visits/:visitId", "me", "page", "meTicketsVisits"),
  // A voucher, bonus, refund or gift movement: <entry> is <kind>.<ms>.
  credit: row("/me/tickets/credits/:placeId/:entry", "me", "page", "meTicketsVisits"),
  gift: row("/me/tickets/gifts/:giftId", "me", "page", "meTicketsVisits", false),
  pay: row("/wallet", "pay", "tab", null),
  // The pay screens own the whole frame: no bar, the header's back is the way out.
  payCode: row("/wallet/pay", "pay", "page", "pay", false),
  payBill: row("/wallet/bill/:billId", "pay", "page", "pay", false),
  payReceipt: row("/wallet/receipt/:paymentId", "pay", "page", "pay", false),
  // The Wallet's pages light Pay and land back on it.
  walletPlace: row("/wallet/place/:placeId", "pay", "page", "pay", false),
  walletGift: row("/wallet/gift/:token", "pay", "page", "pay"),
  walletSend: row("/wallet/send", "pay", "page", "pay"),
  walletPlaceSend: row("/wallet/place/:placeId/send", "pay", "page", "walletPlace", false),
  me: row("/me", "me", "tab", null),
  // Sign holds Me's slot while the visitor is anonymous.
  sign: row("/sign", "me", "tab", null),
  meProfile: row("/me/profile", "me", "page", "me"),
  meInstagram: row("/me/instagram", "me", "page", "me"),
  mePhone: row("/me/phone", "me", "page", "me"),
  // The Welcome list: phone, Instagram, photo (MESITA-5748).
  meWelcome: row("/me/welcome", "me", "page", "me"),
  // What the Partners program is, and the way to partners.mesita.ai
  // (MESITA-5790), while the server's genesis_partners is on.
  mePartners: row("/me/partners", "me", "page", "me"),
  mePlan: row("/me/plan", "me", "page", "me"),
  meGift: row("/me/gift", "me", "page", "me"),
  meSaved: row("/me/saved", "me", "page", "me"),
  meNotifications: row("/me/notifications", "me", "page", "me"),
  // Bookings' list, one address per chip: Upcoming (the default), Past,
  // Calendar. Bare /reservations forwards to Upcoming. A reservation's own
  // page stays /reservation/<id>: a (.)reservations/[id] panel would catch
  // /reservations/past, since Next runs intercepts before real pages.
  reservationsUpcoming: row("/reservations/upcoming", "bookings", "tab", null),
  reservationsPast: row("/reservations/past", "bookings", "tab", null),
  reservationsCalendar: row("/reservations/calendar", "bookings", "tab", null),
  // Tickets opens on Visits; bare /me/tickets forwards there.
  meTicketsVisits: row("/me/tickets/visits", "me", "page", "me"),
  // One kind of ticket: the same page, its chip picked.
  meTicketsKind: row("/me/tickets/:kind", "me", "page", "me"),
  meSettings: row("/me/settings", "me", "page", "me"),
  meSettingsContact: row("/me/settings/contact", "me", "page", "meSettings"),
  meSettingsRefunds: row("/me/settings/refunds", "me", "page", "meSettings"),
  meSettingsFeedback: row("/me/settings/feedback", "me", "page", "meSettings"),
  meIntegrations: row("/me/settings/integrations", "me", "page", "meSettings"),
  // Payment methods, a Me cell: the saved card, Apple Pay, Google Pay.
  meMethods: row("/me/methods", "me", "page", "me", false),
  // /methods/new stays the add page: a fixed segment beats this param.
  meMethodsNew: row("/me/methods/new", "me", "page", "meMethods"),
  meMethod: row("/me/methods/:cardId", "me", "page", "meMethods", false),
} as const satisfies Record<string, RouteRow>;

export type RouteId = keyof typeof ROUTE_MAP;

/** Live addresses outside the shell (no bar, no row). */
export const ENTRY_PATHS = {
  cover: "/",
} as const;

// ─── THE PARTNERS SITE (MESITA-5772) ────────────────────────────────────────
// partners.mesita.ai is served by this app: its proxy rewrites every address
// on that host into app/(partners)/partners, and answers 404 for that folder
// on every other host. It is not a shell screen: no row above, no bar, no
// edge wall (the console reads the session itself; the partner Edge
// Functions are the wall).

/** The partners site's host. */
export const PARTNERS_HOST = "partners.mesita.ai";

/** Where the partners site's pages live in the route tree. Never a link:
 *  on the partners host the console is `/`. */
export const PARTNERS_ROOT = "/partners";

/** The partner console's four entries and no fifth (Genesis I4, MESITA-5788),
 *  in the order the console shows them. `path` is the address on the
 *  partners host; the page is `app/(partners)/partners<path>`. */
export const PARTNERS_CONSOLE = [
  { id: "stripe", path: "/" },
  { id: "code", path: "/code" },
  { id: "purchases", path: "/purchases" },
  { id: "payouts", path: "/payouts" },
] as const;

export type PartnersEntry = (typeof PARTNERS_CONSOLE)[number]["id"];

/** Is this request's Host header the partners site? A port is ignored. */
export function isPartnersHost(host: string | null | undefined): boolean {
  return (host ?? "").toLowerCase().split(":")[0] === PARTNERS_HOST;
}

/** The address of a row with no params (a tab, a Me page). */
export function routeHref(id: RouteId): string {
  return ROUTE_MAP[id].pattern;
}

const COMPILED = (Object.keys(ROUTE_MAP) as RouteId[]).map((id) => {
  const segs = ROUTE_MAP[id].pattern.split("/").filter(Boolean);
  return { id, segs, fixed: segs.filter((x) => !x.startsWith(":")).length };
});

/** The screen a pathname shows, or null (a redirect, an unknown address).
 *  A fixed segment beats a `:param` (/place/google/x is not /place/:id). */
export function routeFor(pathname: string): RouteId | null {
  const parts = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean);
  let best: { id: RouteId; fixed: number } | null = null;
  for (const c of COMPILED) {
    if (c.segs.length !== parts.length) continue;
    if (!c.segs.every((x, i) => x.startsWith(":") || x === parts[i])) continue;
    if (!best || c.fixed > best.fixed) best = { id: c.id, fixed: c.fixed };
  }
  return best?.id ?? null;
}

/** The bar tab a pathname lights: its row's, or, for an address with no row,
 *  its first segment's tab. */
export function tabFor(pathname: string): ConsumerTab | null {
  const id = routeFor(pathname);
  if (id) return ROUTE_MAP[id].tab;
  const first = `/${pathname.split("/").filter(Boolean)[0] ?? ""}`;
  for (const c of COMPILED) {
    if (`/${c.segs[0] ?? ""}` === first) return ROUTE_MAP[c.id].tab;
  }
  return null;
}

/** Does the bottom bar show on this pathname? */
export function barShowsOn(pathname: string): boolean {
  const id = routeFor(pathname);
  return id ? ROUTE_MAP[id].bar : true;
}

/** Each tab's own screen, the one its bar item opens. */
const TAB_ROOT: Record<ConsumerTab, RouteId> = {
  home: "home",
  search: "search",
  pay: "pay",
  bookings: "reservationsUpcoming",
  me: "me",
};

/** Where Back lands when nothing of ours is under this screen: its parent
 *  row, the tab it lights, or Home. A param in the parent's pattern takes the
 *  same-named param of this pathname (Reserve → its place). */
export function parentHref(pathname: string): string {
  const id = routeFor(pathname);
  if (!id) {
    const tab = tabFor(pathname);
    return tab ? routeHref(TAB_ROOT[tab]) : routeHref("home");
  }
  const parent = ROUTE_MAP[id].parent as RouteId | null;
  if (!parent) return routeHref("home");
  const own = ROUTE_MAP[id].pattern.split("/").filter(Boolean);
  const parts = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean);
  const params = new Map(own.map((x, i) => [x, parts[i]] as const));
  return (
    "/" +
    ROUTE_MAP[parent].pattern
      .split("/")
      .filter(Boolean)
      .map((x) => (x.startsWith(":") ? (params.get(x) ?? x) : x))
      .join("/")
  );
}

/** `pathname` is `root` itself or under it (`/me` matches `/me/plan`, never
 *  `/menu`). A trailing slash on `root` is ignored. */
export function isAtRoute(pathname: string, root: string): boolean {
  const r = root.endsWith("/") ? root.slice(0, -1) : root;
  return pathname === r || pathname.startsWith(`${r}/`);
}

/** Is `pathname` the screen of row `id`? */
export function isRoute(pathname: string, id: RouteId): boolean {
  return routeFor(pathname) === id;
}

/** /place/<id>/reserve: a full page, never the place slide-over. */
export function isPlaceReservePath(pathname: string): boolean {
  return isRoute(pathname.replace(/\/+$/, ""), "placeReserve");
}

/** A Mesita row id (a place, a bill, a payment): the money routes take
 *  nothing else in their id segment. */
export function isRouteId(id: string | null | undefined): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  );
}

/** HOME OPENS ON A ROLL (Pato: Nearby 50%, Popular 25%, Social 25%): every
 *  "go Home" rolls here and goes straight to the rolled tab. A dead place's
 *  `gone` rides along and never rolls Social: its notice prunes the places
 *  list. */
export function rollHomePath(
  opts: { gone?: string } = {},
  roll: number = Math.random(),
): string {
  const { gone } = opts;
  const path =
    roll < 0.5
      ? ROUTE_MAP.home.pattern
      : roll < 0.75 || gone
        ? ROUTE_MAP.homePopular.pattern
        : ROUTE_MAP.homeSocial.pattern;
  return gone ? `${path}?gone=${encodeURIComponent(gone)}` : path;
}

/** One of Home's three tab addresses. */
export function isHomeTabPath(pathname: string): boolean {
  const id = routeFor(pathname);
  return id === "home" || id === "homePopular" || id === "homeSocial";
}

// ─── WHO MAY OPEN A SCREEN ──────────────────────────────────────────────────
// A visitor with no onboarded account opens these rows and nothing else; the
// proxy, the shell layout and the walled pages all read this one list.
const OPEN_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>([
  "home",
  "homePopular",
  "homeSocial",
  "search",
  "place",
  // Contact and a menu file are the place's own public links.
  "placeContact",
  "placeMenu",
  "sign",
]);

/** Can a visitor without an onboarded account open this pathname? */
export function isOpenToAnonymous(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const id = routeFor(path);
  return id !== null && OPEN_ROUTES.has(id);
}

/** Every first segment a row lives under: the edge auth wall's list. */
export function shellRoots(): string[] {
  return [...new Set(COMPILED.map((c) => `/${c.segs[0]}`))];
}

/** Addresses that 308 through a panel route before they render. */
const LEGACY_PANEL_PREFIXES = ["/saved/place/", "/saved/reservation/"] as const;

/**
 * Does this path paint inside a routed modal shell? A `panel` row.
 * SlideOverShell returns null when this is false, so an @modal intercept
 * whose row is not a panel renders BLANK; the route-map tests hold every
 * intercept to a panel row, and only those rows to one.
 */
export function isModalContractPath(pathname: string): boolean {
  const id = routeFor(pathname);
  if (id) return ROUTE_MAP[id].kind === "panel";
  return LEGACY_PANEL_PREFIXES.some((p) => pathname.startsWith(p));
}
