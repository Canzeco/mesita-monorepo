// THE GUEST WEB'S ROUTE MAP (MESITA-6435): the only place a guest-web address
// is written. Imported from the old guest web's lib/routes/map.ts
// (f89818baa^), trimmed to the rows a visitor without an account can open:
// the web is browse-only (MESITA-6431), so there are no member, partners or
// legacy rows. The menu, the bottom bar and Back all read it.
//
// THE WORDS. tab: one of the menu's four. page: pushed over the screen it was
// opened from; it has Back. panel: a place, beside the feed on a desktop and
// full screen on a phone. An address says what the thing is; `parent` says
// where Back lands.
//
//   label     tab key   tab address
//   Add       create    /add (Add a place, MESITA-6706; a tab since MESITA-6826; /create until MESITA-6890)
//   Home      home      /  (its old lenses /home/* are 308s to /, MESITA-6709)
//   Search    search    /search
//   App       app       /app (every Mesita app; the web never signs in)
//
// For business (/business, Mesita Business; /about until MESITA-6614) is no
// tab since MESITA-6485: the top bar and the App page link it, and it
// lights App.

/** The menu's tabs, in order. */
export type GuestTab = "create" | "home" | "search" | "app" | "business" | "referrals";

/** How a screen arrives: a menu `tab`, a pushed `page`, or a `panel`. */
export type RouteKind = "tab" | "page" | "panel";

type RouteRow<P extends string = string> = {
  /** Segments; `:name` takes any one segment. */
  pattern: P;
  tab: GuestTab;
  kind: RouteKind;
  /** The row Back lands on when nothing of ours is under this screen. */
  parent: string | null;
  /** Does the phone's bottom bar show? */
  bar: boolean;
};

const row = <P extends string>(
  pattern: P,
  tab: GuestTab,
  kind: RouteKind,
  parent: string | null,
  bar = true,
): RouteRow<P> => ({ pattern, tab, kind, parent, bar });

export const ROUTE_MAP = {
  home: row("/", "home", "tab", null),
  search: row("/search", "search", "tab", null),
  // A place owns the whole phone screen (Back is the way out); on a desktop
  // it opens in the right column.
  place: row("/place/:id", "home", "panel", "home", false),
  placeContact: row("/place/:id/contact", "home", "page", "place", false),
  // One stored menu file; menuId is its index in products.menu.
  placeMenu: row("/place/:id/menu/:menuId", "home", "page", "place", false),
  // The App page lists every Mesita app (MESITA-6485): the web never signs
  // anyone in. For business is opened from it.
  app: row("/app", "app", "tab", null),
  // Its pink header keeps only the mark; the bottom bar is its menu
  // (MESITA-6826, Pato: "the menu must be at the bottom").
  // Business App is its own tab since MESITA-6886 (Pato: "Discover, Create,
  // Consumer App, Business App. FOUR ITEMS").
  business: row("/business", "business", "tab", null),
  // Referrals (MESITA-6712): its own page, no longer only a modal.
  // The bar shows here too (MESITA-6848): without it a phone had no way out.
  // Inside Create since MESITA-6886 (Pato: "inside create page include the
  // referrals page"): Create's page shows it under its own block, and this
  // address lights Create.
  referrals: row("/referrals", "create", "page", "create"),
  // Create (MESITA-6706): one big field that opens Add a place. A tab again
  // since MESITA-6886 (MESITA-6880 had put it inside Discover behind a bar),
  // with Referrals inside it.
  create: row("/add", "create", "tab", null),
} as const satisfies Record<string, RouteRow>;

export type RouteId = keyof typeof ROUTE_MAP;

/** The address of a row with no params (a tab). */
export function routeHref(id: RouteId): string {
  return ROUTE_MAP[id].pattern;
}

const COMPILED = (Object.keys(ROUTE_MAP) as RouteId[]).map((id) => {
  const segs = ROUTE_MAP[id].pattern.split("/").filter(Boolean);
  return { id, segs, fixed: segs.filter((x) => !x.startsWith(":")).length };
});

/** The screen a pathname shows, or null (an unknown address). A fixed
 *  segment beats a `:param`. */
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

/** The tab a pathname lights: its row's, or, for an address with no row,
 *  its first segment's tab. */
export function tabFor(pathname: string): GuestTab | null {
  const id = routeFor(pathname);
  if (id) return ROUTE_MAP[id].tab;
  const first = pathname.split("/").filter(Boolean)[0];
  if (!first) return null;
  for (const c of COMPILED) {
    if (c.segs[0] === first) return ROUTE_MAP[c.id].tab;
  }
  return null;
}

/** Does the phone's bottom bar show on this pathname? */
export function barShowsOn(pathname: string): boolean {
  const id = routeFor(pathname);
  return id ? ROUTE_MAP[id].bar : true;
}

/** `pathname` is `root` itself or under it (`/place` matches `/place/1`,
 *  never `/places`). A trailing slash on `root` is ignored. */
export function isAtRoute(pathname: string, root: string): boolean {
  const r = root.endsWith("/") ? root.slice(0, -1) : root;
  return pathname === r || pathname.startsWith(`${r}/`);
}

/** A Mesita row id (a place): the place routes take nothing else in their
 *  id segment. */
export function isRouteId(id: string | null | undefined): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  );
}

// ─── WHO MAY OPEN A SCREEN ──────────────────────────────────────────────────
// The web is anonymous only (MESITA-6431): every row above is open, and this
// list is the one that says so. A row added later that needs the app stays
// out of it.
const OPEN_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>([
  "home",
  "search",
  "place",
  "placeContact",
  "placeMenu",
  "app",
  "business",
  "referrals",
  "create",
]);

/** Can a visitor without an account open this pathname? */
export function isOpenToAnonymous(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const id = routeFor(path);
  return id !== null && OPEN_ROUTES.has(id);
}
